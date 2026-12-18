if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase8-messaging.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import app from "../src/app";
import { prisma } from "../src/config/database";
import { authService } from "../src/services/auth.service";
import { messageService } from "../src/services/message.service";
import { createNotification } from "../src/services/notification.service";
import { initSocketServer } from "../src/realtime/socket";
import { deletePrivateFile } from "../src/utils/storage";

function waitForEvent<T>(
  socket: ClientSocket,
  event: string,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for socket event: ${event}`)),
      timeoutMs
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function emitWithAck<T>(
  socket: ClientSocket,
  event: string,
  payload: unknown,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for ACK on event: ${event}`)),
      timeoutMs
    );
    socket.emit(event, payload, (res: T) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

async function expectStatus(
  fn: () => Promise<unknown>,
  expectedStatus: number,
  label: string
) {
  try {
    await fn();
  } catch (err: unknown) {
    const code = (err as { statusCode?: number }).statusCode;
    assert.equal(code, expectedStatus, `${label}: expected ${expectedStatus}, got ${code}`);
    return;
  }
  assert.fail(`${label}: expected ${expectedStatus} error but succeeded`);
}

async function main() {
  const stamp = Date.now();
  const pwHash = await bcrypt.hash("StrongPass@1234", 10);
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const createdAttachmentPaths: string[] = [];
  let httpServer: http.Server | null = null;
  let ioServer: ReturnType<typeof initSocketServer> | null = null;
  const clientSockets: ClientSocket[] = [];

  try {
    // Seed plans: Job Seeker Basic (chatAccess=true), Employer Business (chatAccess=true), Employer Starter (chatAccess=false)
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);

    const jsPlan = await prisma.membershipPlan.create({
      data: {
        name: `P8 JS Basic ${stamp}`,
        code: `p8-js-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Basic",
        price: 299,
        monthlyPrice: 299,
        yearlyPrice: 2990,
        durationMonths: 1,
        applicationLimit: 10,
        chatAccess: true,
        features: ["Chat"],
        isActive: true,
      },
    });
    const empBizPlan = await prisma.membershipPlan.create({
      data: {
        name: `P8 Emp Biz ${stamp}`,
        code: `p8-emp-biz-${stamp}`,
        audience: "EMPLOYER",
        description: "Business",
        price: 4999,
        monthlyPrice: 4999,
        yearlyPrice: 49990,
        durationMonths: 3,
        jobPostLimit: 15,
        chatAccess: true,
        viewApplicantsAccess: true,
        features: ["Chat"],
        isActive: true,
      },
    });
    const empStarterPlan = await prisma.membershipPlan.create({
      data: {
        name: `P8 Emp Starter ${stamp}`,
        code: `p8-emp-start-${stamp}`,
        audience: "EMPLOYER",
        description: "Starter",
        price: 1999,
        monthlyPrice: 1999,
        yearlyPrice: 19990,
        durationMonths: 1,
        jobPostLimit: 3,
        chatAccess: false,
        viewApplicantsAccess: true,
        features: ["No chat"],
        isActive: true,
      },
    });
    createdPlanIds.push(jsPlan.id, empBizPlan.id, empStarterPlan.id);

    // Users: Job Seeker A (active chat), Employer Business B (active chat), Outsider C (active chat), Starter Employer D (no chat), Suspended E
    const makeSeeker = async (tag: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") => {
      const reg = await authService.register({
        fullName: `Seeker ${tag}`,
        email: `p8-${tag}-${stamp}@example.com`,
        password: "StrongPass@1234",
        role: "JOB_SEEKER",
        designation: "Nurse",
        acceptTerms: true,
      });
      createdUserIds.push(reg.user.id);
      if (status !== "ACTIVE") {
        await prisma.user.update({ where: { id: reg.user.id }, data: { status } });
      }
      const profile = await prisma.jobSeekerProfile.findUniqueOrThrow({
        where: { userId: reg.user.id },
      });
      await prisma.jobSeekerProfile.update({
        where: { id: profile.id },
        data: { verificationStatus: "VERIFIED", visibleToEmployers: true },
      });
      await prisma.subscription.create({
        data: {
          userId: reg.user.id,
          planId: jsPlan.id,
          billingCycle: "MONTHLY",
          pricePaid: 299,
          status: "ACTIVE",
          startsAt: now,
          endsAt: nextMonth,
          planNameSnapshot: jsPlan.name,
          planCodeSnapshot: jsPlan.code,
          priceSnapshot: 299,
          durationMonthsSnapshot: 1,
          applicationLimitSnapshot: 10,
          chatAccessSnapshot: true,
          isTestSubscription: false,
          payments: {
            create: {
              userId: reg.user.id,
              provider: "TEST_GATEWAY",
              transactionRef: `tx-p8-${tag}-${stamp}`,
              invoiceNumber: `INV-P8-${tag}-${stamp}`,
              amount: 299,
              status: "CONFIRMED",
              isTestPayment: false,
              paidAt: now,
            },
          },
        },
      });
      const loginRes =
        status === "ACTIVE"
          ? await authService.login({
              email: `p8-${tag}-${stamp}@example.com`,
              password: "StrongPass@1234",
              role: "JOB_SEEKER",
            })
          : null;
      const sessionRow = await prisma.session.findFirstOrThrow({
        where: { userId: reg.user.id, revokedAt: null },
        orderBy: { createdAt: "desc" },
      });
      return {
        user: reg.user,
        profile,
        token: loginRes?.token ?? reg.token,
        sessionId: sessionRow.id,
      };
    };

    const makeEmployer = async (tag: string, plan: typeof empBizPlan) => {
      const reg = await authService.register({
        fullName: `Employer ${tag}`,
        email: `p8-emp-${tag}-${stamp}@example.com`,
        password: "StrongPass@1234",
        role: "EMPLOYER",
        organizationName: `Hospital ${tag} ${stamp}`,
        organizationType: "Hospital",
        acceptTerms: true,
      });
      createdUserIds.push(reg.user.id);
      const empProfile = await prisma.employerProfile.findUniqueOrThrow({
        where: { userId: reg.user.id },
      });
      await prisma.employerProfile.update({
        where: { id: empProfile.id },
        data: { verificationStatus: "VERIFIED" },
      });
      await prisma.subscription.create({
        data: {
          userId: reg.user.id,
          planId: plan.id,
          billingCycle: "MONTHLY",
          pricePaid: Number(plan.price),
          status: "ACTIVE",
          startsAt: now,
          endsAt: nextMonth,
          planNameSnapshot: plan.name,
          planCodeSnapshot: plan.code,
          priceSnapshot: Number(plan.price),
          durationMonthsSnapshot: plan.durationMonths,
          jobPostLimitSnapshot: plan.jobPostLimit ?? 3,
          chatAccessSnapshot: plan.chatAccess,
          viewApplicantsAccessSnapshot: true,
          isTestSubscription: false,
          payments: {
            create: {
              userId: reg.user.id,
              provider: "TEST_GATEWAY",
              transactionRef: `tx-p8-emp-${tag}-${stamp}`,
              invoiceNumber: `INV-P8-EMP-${tag}-${stamp}`,
              amount: Number(plan.price),
              status: "CONFIRMED",
              isTestPayment: false,
              paidAt: now,
            },
          },
        },
      });
      const loginRes = await authService.login({
        email: `p8-emp-${tag}-${stamp}@example.com`,
        password: "StrongPass@1234",
        role: "EMPLOYER",
      });
      const sessionRow = await prisma.session.findFirstOrThrow({
        where: { userId: reg.user.id, revokedAt: null },
        orderBy: { createdAt: "desc" },
      });
      return {
        user: reg.user,
        profile: empProfile,
        token: loginRes.token,
        sessionId: sessionRow.id,
      };
    };

    const jsA = await makeSeeker("jsa");
    const outsiderC = await makeSeeker("outc");
    const suspendedE = await makeSeeker("suspe", "SUSPENDED");
    const empBizB = await makeEmployer("bizb", empBizPlan);
    const empStarterD = await makeEmployer("startd", empStarterPlan);

    // Recruitment relationship: EmpBizB <-> JsA via Job + JobInvitation
    const jobB = await prisma.job.create({
      data: {
        employerId: empBizB.profile.id,
        title: `ICU Nurse ${stamp}`,
        description: "Critical care nursing role with night shift rotation.",
        specialty: "Nursing",
        city: "Kochi",
        state: "Kerala",
        jobType: "FULL_TIME",
        status: "PUBLISHED",
        publishedAt: now,
      },
    });
    await prisma.jobInvitation.create({
      data: {
        jobId: jobB.id,
        employerId: empBizB.profile.id,
        jobSeekerId: jsA.profile.id,
        recruiterName: "Employer bizb",
        message: "We invite you to apply for ICU Nurse.",
        status: "PENDING",
        expiresAt: nextMonth,
      },
    });

    // Conversation B <-> A
    const conv = await messageService.createOrGetConversation(empBizB.user.id, {
      participantId: jsA.profile.id,
      type: "PROFESSIONAL",
    });

    // Starter employer cannot create conversation
    await expectStatus(
      () =>
        messageService.createOrGetConversation(empStarterD.user.id, {
          participantId: jsA.profile.id,
          type: "PROFESSIONAL",
        }),
      403,
      "Starter employer chat restricted"
    );

    // Start HTTP + Socket.IO server on ephemeral port
    httpServer = http.createServer(app);
    ioServer = initSocketServer(httpServer);
    await new Promise<void>((resolve) => httpServer!.listen(0, "127.0.0.1", resolve));
    const port = (httpServer.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Unauthorized & Suspended Socket Handshakes Rejected
    const unauthSock = ioClient(baseUrl, { path: "/socket.io", autoConnect: true, reconnection: false });
    clientSockets.push(unauthSock);
    const unauthErr = await waitForEvent<Error>(unauthSock, "connect_error");
    assert.ok(unauthErr.message.length > 0);
    unauthSock.disconnect();

    const suspToken = authService.issueSocketToken({
      id: suspendedE.user.id,
      role: "JOB_SEEKER",
      sessionId: suspendedE.sessionId,
    });
    const suspSock = ioClient(baseUrl, {
      path: "/socket.io",
      auth: { token: suspToken },
      reconnection: false,
    });
    clientSockets.push(suspSock);
    const suspErr = await waitForEvent<Error>(suspSock, "connect_error");
    assert.ok(suspErr.message.includes("not active") || suspErr.message.length > 0);
    suspSock.disconnect();

    // 2. Authorized Real-Time Socket Connections (cookie auth for JsA, socketToken for EmpBizB)
    const jsSock = ioClient(baseUrl, {
      path: "/socket.io",
      extraHeaders: { Cookie: `d5_connect_session=${jsA.token}` },
      transports: ["websocket", "polling"],
    });
    const empToken = authService.issueSocketToken({
      id: empBizB.user.id,
      role: "EMPLOYER",
      sessionId: empBizB.sessionId,
    });
    const empSock = ioClient(baseUrl, {
      path: "/socket.io",
      auth: { token: empToken },
      transports: ["websocket", "polling"],
    });
    const outToken = authService.issueSocketToken({
      id: outsiderC.user.id,
      role: "JOB_SEEKER",
      sessionId: outsiderC.sessionId,
    });
    const outSock = ioClient(baseUrl, {
      path: "/socket.io",
      auth: { token: outToken },
      transports: ["websocket", "polling"],
    });
    clientSockets.push(jsSock, empSock, outSock);

    await Promise.all([
      waitForEvent(jsSock, "connect"),
      waitForEvent(empSock, "connect"),
      waitForEvent(outSock, "connect"),
    ]);

    // Unauthorized socket cannot join another user's conversation
    const outJoinAck = await emitWithAck<{ ok: boolean; error?: string }>(
      outSock,
      "conversation:join",
      { conversationId: conv.id }
    );
    assert.equal(outJoinAck.ok, false, "Unauthorized user cannot join conversation room");

    // Authorized users join room
    const jsJoinAck = await emitWithAck<{ ok: boolean }>(
      jsSock,
      "conversation:join",
      { conversationId: conv.id }
    );
    assert.equal(jsJoinAck.ok, true);

    // Presence query verifies online status cleanly for peers and hides non-peers
    const presenceRes = await emitWithAck<{
      ok: boolean;
      statuses: Record<string, { isOnline: boolean; lastSeenAt: string | null }>;
    }>(empSock, "presence:query", { userIds: [jsA.user.id, outsiderC.user.id] });
    assert.equal(presenceRes.ok, true);
    assert.equal(presenceRes.statuses[jsA.user.id]?.isOnline, true);
    assert.equal(presenceRes.statuses[outsiderC.user.id], undefined);

    // 3. Typing indicator delivery
    const typingPromise = waitForEvent<{ conversationId: string; isTyping: boolean }>(
      jsSock,
      "typing:update"
    );
    empSock.emit("typing:start", { conversationId: conv.id });
    const typingEvt = await typingPromise;
    assert.equal(typingEvt.conversationId, conv.id);
    assert.equal(typingEvt.isTyping, true);

    // 4. Real-time message delivery + persistence + idempotent reconnect deduplication
    const clientMsgId = `cli-${stamp}-1`;
    const incomingPromise = waitForEvent<{
      conversationId: string;
      message: { id: string; content: string; sender: string };
    }>(jsSock, "message:new");
    const notifPromise = waitForEvent<{ id: string; type: string }>(
      jsSock,
      "notification:new"
    );

    const sendAck = await emitWithAck<{ ok: boolean; data?: { id: string } }>(
      empSock,
      "message:send",
      {
        conversationId: conv.id,
        content: "Welcome! Can you join ICU shift on Monday?",
        clientMessageId: clientMsgId,
      }
    );
    assert.equal(sendAck.ok, true);
    const incomingMsg = await incomingPromise;
    assert.equal(incomingMsg.conversationId, conv.id);
    assert.equal(incomingMsg.message.sender, "OTHER");
    assert.equal(incomingMsg.message.id, sendAck.data!.id);
    const notifEvt = await notifPromise;
    assert.equal(notifEvt.type, "NEW_MESSAGE");

    // Retry with identical clientMessageId returns same message & creates zero duplicate DB rows
    const retryAck = await emitWithAck<{ ok: boolean; data?: { id: string } }>(
      empSock,
      "message:send",
      {
        conversationId: conv.id,
        content: "Welcome! Can you join ICU shift on Monday?",
        clientMessageId: clientMsgId,
      }
    );
    assert.equal(retryAck.ok, true);
    assert.equal(retryAck.data!.id, sendAck.data!.id);
    const countWithCliId = await prisma.message.count({
      where: { conversationId: conv.id, clientMessageId: clientMsgId },
    });
    assert.equal(countWithCliId, 1, "Duplicate retry message prevented");

    // Polling fallback REST API returns the persisted message cleanly
    const restConv = await messageService.getMessages(jsA.user.id, conv.id, {});
    assert.ok(restConv.items.some((m) => m.id === sendAck.data!.id));

    // 5. Read receipt propagation
    const receiptPromise = waitForEvent<{ conversationId: string; readAt: string }>(
      empSock,
      "conversation:read_receipt"
    );
    await emitWithAck<{ ok: boolean }>(jsSock, "conversation:read", {
      conversationId: conv.id,
    });
    const receipt = await receiptPromise;
    assert.equal(receipt.conversationId, conv.id);
    assert.ok(receipt.readAt);

    // 6. Private Attachments via HTTP upload + download security + invalid type rejection
    const badForm = new FormData();
    badForm.append("content", "Bad file test");
    badForm.append("attachment", new Blob(["not a pdf"], { type: "application/pdf" }), "fake.pdf");
    const badRes = await fetch(`${baseUrl}/api/v1/employer/conversations/${conv.id}/messages`, {
      method: "POST",
      headers: { Cookie: `d5_connect_session=${empBizB.token}` },
      body: badForm,
    });
    assert.equal(badRes.status, 400, "Spoofed PDF attachment rejected");

    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF", "utf8");
    const goodForm = new FormData();
    goodForm.append("content", "Shift schedule PDF");
    goodForm.append(
      "attachment",
      new Blob([pdfBytes], { type: "application/pdf" }),
      "shift-schedule.pdf"
    );
    const uploadRes = await fetch(`${baseUrl}/api/v1/employer/conversations/${conv.id}/messages`, {
      method: "POST",
      headers: { Cookie: `d5_connect_session=${empBizB.token}` },
      body: goodForm,
    });
    assert.equal(uploadRes.status, 201, "Authorized attachment uploaded");
    const uploadedJson = (await uploadRes.json()) as {
      data: { id: string; attachment?: { fileName: string; mimeType: string } };
    };
    assert.equal(uploadedJson.data.attachment?.mimeType, "application/pdf");

    const dbMsgWithFile = await prisma.message.findUniqueOrThrow({
      where: { id: uploadedJson.data.id },
    });
    if (dbMsgWithFile.attachmentPath) {
      createdAttachmentPaths.push(dbMsgWithFile.attachmentPath);
    }

    // Authorized participant can stream private attachment
    const dlAuthRes = await fetch(
      `${baseUrl}/api/v1/job-seeker/conversations/${conv.id}/messages/${uploadedJson.data.id}/attachment?inline=true`,
      { headers: { Cookie: `d5_connect_session=${jsA.token}` } }
    );
    assert.equal(dlAuthRes.status, 200);
    assert.equal(dlAuthRes.headers.get("cache-control"), "private, no-store");

    // Unauthorized outsider blocked from private attachment
    const dlUnauthRes = await fetch(
      `${baseUrl}/api/v1/job-seeker/conversations/${conv.id}/messages/${uploadedJson.data.id}/attachment`,
      { headers: { Cookie: `d5_connect_session=${outsiderC.token}` } }
    );
    assert.equal(dlUnauthRes.status, 404);

    // 7. Blocked-user restrictions on Socket.IO + REST
    await messageService.blockParticipant(jsA.user.id, conv.id);
    const blockedAck = await emitWithAck<{ ok: boolean; error?: string }>(
      empSock,
      "message:send",
      { conversationId: conv.id, content: "Blocked check" }
    );
    assert.equal(blockedAck.ok, false, "Blocked peer cannot send via Socket.IO");
    await expectStatus(
      () => messageService.sendMessage(empBizB.user.id, conv.id, { content: "Blocked REST" }),
      403,
      "Blocked peer cannot send via REST"
    );
    await messageService.unblockParticipant(jsA.user.id, conv.id);

    // 8. Starter Employer socket restriction check
    const startToken = authService.issueSocketToken({
      id: empStarterD.user.id,
      role: "EMPLOYER",
      sessionId: empStarterD.sessionId,
    });
    const startSock = ioClient(baseUrl, {
      path: "/socket.io",
      auth: { token: startToken },
    });
    clientSockets.push(startSock);
    await waitForEvent(startSock, "connect");
    const starterAck = await emitWithAck<{ ok: boolean; error?: string }>(
      startSock,
      "message:send",
      { conversationId: conv.id, content: "Hi" }
    );
    assert.equal(starterAck.ok, false, "Starter employer socket message blocked");

    // 9. Notification deduplication check
    await createNotification(prisma, {
      userId: jsA.user.id,
      type: "APPLICATION_STATUS_CHANGED",
      title: "Status Update",
      message: "Shortlisted for ICU",
      entityType: "JobApplication",
      entityId: jobB.id,
    });
    await createNotification(prisma, {
      userId: jsA.user.id,
      type: "APPLICATION_STATUS_CHANGED",
      title: "Status Update",
      message: "Shortlisted for ICU",
      entityType: "JobApplication",
      entityId: jobB.id,
    });
    const dedupCount = await prisma.notification.count({
      where: { userId: jsA.user.id, entityId: jobB.id, title: "Status Update" },
    });
    assert.equal(dedupCount, 1, "Duplicate identical notification suppressed");

    console.log("ALL PHASE 8 REAL-TIME MESSAGING TESTS PASSED!");
  } finally {
    for (const s of clientSockets) {
      try { s.close(); } catch {}
    }
    if (ioServer) {
      try { await ioServer.close(); } catch {}
    }
    if (httpServer) {
      try { httpServer.closeAllConnections?.(); httpServer.close(); } catch {}
    }
    for (const p of createdAttachmentPaths) {
      await deletePrivateFile(p);
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await prisma.notification.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.userBlock.deleteMany({
        where: {
          OR: [
            { blockerUserId: { in: createdUserIds } },
            { blockedUserId: { in: createdUserIds } },
          ],
        },
      });
      await prisma.conversation.deleteMany({
        where: { participants: { some: { userId: { in: createdUserIds } } } },
      });
      await prisma.jobInvitation.deleteMany({
        where: {
          OR: [
            { employer: { userId: { in: createdUserIds } } },
            { jobSeeker: { userId: { in: createdUserIds } } },
          ],
        },
      });
      await prisma.job.deleteMany({
        where: { employer: { userId: { in: createdUserIds } } },
      });
      await prisma.payment.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.subscription.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (createdPlanIds.length > 0) {
      await prisma.membershipPlan.deleteMany({
        where: { id: { in: createdPlanIds } },
      });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("PHASE 8 TEST FAILED:", err);
  process.exit(1);
});

