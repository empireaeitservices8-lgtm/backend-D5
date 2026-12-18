if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase7-network.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { prisma } from "../src/config/database";
import { networkService } from "../src/services/network.service";
import { networkFeedGroupService } from "../src/services/networkFeedGroup.service";

async function expectStatus(
  fn: () => Promise<unknown>,
  expectedStatus: number,
  label: string
) {
  try {
    await fn();
  } catch (err: unknown) {
    const code = (err as { statusCode?: number }).statusCode;
    assert.equal(
      code,
      expectedStatus,
      `${label}: expected ${expectedStatus}, got ${code}`
    );
    return;
  }
  assert.fail(`${label}: expected ${expectedStatus} error but succeeded`);
}

async function main() {
  const stamp = Date.now();
  const pwHash = await bcrypt.hash("StrongPass@1234", 10);
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdPostIds: string[] = [];

  try {
    // Seed Admin + 5 Job Seekers covering verified, unverified, hidden, suspended, blocked, mutual/same specialty
    const admin = await prisma.user.create({
      data: {
        email: `p7-admin-${stamp}@example.com`,
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        fullName: "Phase7 Moderator Admin",
      },
    });
    createdUserIds.push(admin.id);

    const makeJs = async (opts: {
      tag: string;
      fullName: string;
      specialty: string;
      city: string;
      state: string;
      degree: string;
      verificationStatus?: "VERIFIED" | "PENDING";
      visibleToEmployers?: boolean;
      status?: "ACTIVE" | "SUSPENDED";
    }) => {
      const user = await prisma.user.create({
        data: {
          email: `p7-${opts.tag}-${stamp}@example.com`,
          passwordHash: pwHash,
          role: "JOB_SEEKER",
          status: opts.status ?? "ACTIVE",
          fullName: opts.fullName,
          jobSeekerProfile: {
            create: {
              designation: "Specialist",
              specialty: opts.specialty,
              city: opts.city,
              state: opts.state,
              experienceYears: 6,
              verificationStatus: opts.verificationStatus ?? "VERIFIED",
              visibleToEmployers: opts.visibleToEmployers ?? true,
              education: {
                create: {
                  degree: opts.degree,
                  institution: "Medical College",
                  graduationYear: 2018,
                },
              },
            },
          },
        },
        include: { jobSeekerProfile: true },
      });
      createdUserIds.push(user.id);
      return { user, profile: user.jobSeekerProfile! };
    };

    const uA = await makeJs({
      tag: "a",
      fullName: "Dr. Meera Nair",
      specialty: "Cardiology",
      city: "Kochi",
      state: "Kerala",
      degree: "MD Cardiology",
    });
    const uB = await makeJs({
      tag: "b",
      fullName: "Dr. Rahul Menon",
      specialty: "Cardiology",
      city: "Kochi",
      state: "Kerala",
      degree: "MD Cardiology",
    });
    const uC = await makeJs({
      tag: "c",
      fullName: "Dr. Kavya Iyer",
      specialty: "Cardiology",
      city: "Chennai",
      state: "Tamil Nadu",
      degree: "MBBS",
    });
    const uUnverified = await makeJs({
      tag: "unver",
      fullName: "Nurse Arjun Das",
      specialty: "Nursing",
      city: "Kochi",
      state: "Kerala",
      degree: "BSc Nursing",
      verificationStatus: "PENDING",
    });
    const uBlocked = await makeJs({
      tag: "blk",
      fullName: "Dr. Vikram Blocked",
      specialty: "Cardiology",
      city: "Kochi",
      state: "Kerala",
      degree: "MD Cardiology",
    });
    const uSuspended = await makeJs({
      tag: "susp",
      fullName: "Dr. Sanjay Suspended",
      specialty: "Cardiology",
      city: "Kochi",
      state: "Kerala",
      degree: "MD Cardiology",
      status: "SUSPENDED",
    });
    const uHidden = await makeJs({
      tag: "hid",
      fullName: "Dr. Priya Hidden",
      specialty: "Cardiology",
      city: "Kochi",
      state: "Kerala",
      degree: "MD Cardiology",
      visibleToEmployers: false,
    });

    // Block uBlocked <-> uA
    await prisma.userBlock.create({
      data: {
        blockerUserId: uA.user.id,
        blockedUserId: uBlocked.user.id,
      },
    });

    // 1. Connection Management
    await expectStatus(
      () => networkService.sendRequest(uA.user.id, { professionalId: uA.profile.id }),
      400,
      "Self-connection rejected"
    );
    await expectStatus(
      () => networkService.sendRequest(uA.user.id, { professionalId: uBlocked.profile.id }),
      403,
      "Blocked peer connection rejected"
    );

    const reqAB = await networkService.sendRequest(uA.user.id, {
      professionalId: uB.profile.id,
      message: "Let us collaborate",
    });
    await expectStatus(
      () => networkService.sendRequest(uA.user.id, { professionalId: uB.profile.id }),
      409,
      "Duplicate connection request rejected"
    );

    const sentA = await networkService.getSentRequests(uA.user.id);
    assert.ok(sentA.some((r) => r.id === reqAB.id));
    const recB = await networkService.getReceivedRequests(uB.user.id);
    assert.ok(recB.some((r) => r.id === reqAB.id));

    await networkService.respondToRequest(uB.user.id, reqAB.id, { status: "ACCEPTED" });

    // Mutual connection edge: uB <-> uC so uC becomes a shared-connection suggestion for uA
    const reqBC = await networkService.sendRequest(uB.user.id, {
      professionalId: uC.profile.id,
    });
    await networkService.respondToRequest(uC.user.id, reqBC.id, { status: "ACCEPTED" });

    // Cancel & Remove tests using uUnverified
    const reqCancel = await networkService.sendRequest(uA.user.id, {
      professionalId: uUnverified.profile.id,
    });
    await networkService.cancelRequest(uA.user.id, reqCancel.id);

    const summaryA = await networkService.getSummary(uA.user.id);
    assert.equal(summaryA.totalConnections, 1);

    // Notifications created for request & accept
    const notifA = await prisma.notification.findMany({
      where: { userId: uA.user.id, type: "CONNECTION_ACCEPTED" },
    });
    assert.ok(notifA.length >= 1, "Accepted notification created");

    // 2. Suggestions & Visibility Restrictions
    const suggestionsA = await networkService.getSuggestions(uA.user.id, 10);
    const sugIds = suggestionsA.map((s) => s.id);
    assert.ok(sugIds.includes(uC.profile.id), "uC suggested via specialty + mutual connection");
    assert.ok(!sugIds.includes(uA.profile.id), "Self excluded from suggestions");
    assert.ok(!sugIds.includes(uB.profile.id), "Connected peer excluded from suggestions");
    assert.ok(!sugIds.includes(uBlocked.profile.id), "Blocked user excluded from suggestions");
    assert.ok(!sugIds.includes(uSuspended.profile.id), "Suspended user excluded");
    assert.ok(!sugIds.includes(uHidden.profile.id), "Hidden user excluded");
    assert.ok(!sugIds.includes(uUnverified.profile.id), "Unverified user excluded");

    const sugC = suggestionsA.find((s) => s.id === uC.profile.id)!;
    assert.equal(sugC.mutualConnections, 1);
    assert.ok(sugC.suggestionReasons.some((r) => r.includes("shared connection")));

    // 3. Feed Post CRUD, Ownership, Likes, Comments, Shares, Pagination
    await expectStatus(
      () => networkFeedGroupService.createPost(uUnverified.user.id, { content: "Unverified post" }),
      403,
      "Unverified user cannot create post"
    );

    await expectStatus(
      () =>
        networkFeedGroupService.createPost(
          uB.user.id,
          { content: "Invalid image upload test" },
          {
            buffer: Buffer.from("not-an-image"),
            originalname: "fake.png",
            mimetype: "image/png",
            size: 12,
          } as Express.Multer.File
        ),
      400,
      "Invalid image buffer rejected"
    );

    const postB = await networkFeedGroupService.createPost(uB.user.id, {
      content: "Post 1: Cardiology clinical grand rounds summary.",
    });
    createdPostIds.push(postB.id);

    // Create 2 more posts by B to test pagination limit=2
    const postB2 = await networkFeedGroupService.createPost(uB.user.id, {
      content: "Post 2: New echo protocol findings.",
    });
    const postB3 = await networkFeedGroupService.createPost(uB.user.id, {
      content: "Post 3: ACC guidelines update notes.",
    });
    createdPostIds.push(postB2.id, postB3.id);

    // Cross-user post update/delete denied
    await expectStatus(
      () => networkFeedGroupService.updatePost(uA.user.id, postB.id, { content: "Hijack" }),
      404,
      "Non-owner cannot edit post"
    );
    await expectStatus(
      () => networkFeedGroupService.deletePost(uA.user.id, postB.id),
      404,
      "Non-owner cannot delete post"
    );

    await networkFeedGroupService.updatePost(uB.user.id, postB.id, {
      content: "Post 1 Edited: Updated cardiology clinical grand rounds.",
    });

    // Feed pagination & connection-based visibility (uB connected to uA -> visible; uBlocked post hidden from uA)
    const postBlk = await networkFeedGroupService.createPost(uBlocked.user.id, {
      content: "Blocked user post should be hidden from uA",
    });
    createdPostIds.push(postBlk.id);

    const feedPage1 = await networkFeedGroupService.listFeed(uA.user.id, {
      scope: "CONNECTIONS",
      page: 1,
      limit: 2,
    });
    assert.equal(feedPage1.items.length, 2);
    assert.equal(feedPage1.totalPages, 2);

    const feedAllA = await networkFeedGroupService.listFeed(uA.user.id, {
      scope: "ALL",
      page: 1,
      limit: 20,
    });
    assert.ok(!feedAllA.items.some((p) => p.id === postBlk.id), "Blocked author hidden from feed");

    // Likes & notification deduplication
    const like1 = await networkFeedGroupService.toggleLike(uA.user.id, postB.id);
    assert.equal(like1.liked, true);
    assert.equal(like1.likeCount, 1);
    await networkFeedGroupService.toggleLike(uA.user.id, postB.id); // unlike
    const like2 = await networkFeedGroupService.toggleLike(uA.user.id, postB.id); // relike -> dedup notification
    assert.equal(like2.liked, true);
    const likeNotifs = await prisma.notification.findMany({
      where: { userId: uB.user.id, entityId: postB.id, title: "Post Liked" },
    });
    assert.equal(likeNotifs.length, 1, "Duplicate like notification prevented within window");

    // Comments + ownership
    const commentA = await networkFeedGroupService.createComment(uA.user.id, postB.id, {
      content: "Insightful protocol update!",
    });
    await expectStatus(
      () => networkFeedGroupService.updateComment(uC.user.id, commentA.id, { content: "Steal" }),
      404,
      "Non-owner cannot edit comment"
    );
    await networkFeedGroupService.updateComment(uA.user.id, commentA.id, {
      content: "Updated insightful comment!",
    });
    const comments = await networkFeedGroupService.listComments(uA.user.id, postB.id);
    assert.equal(comments.length, 1);
    assert.equal(comments[0].content, "Updated insightful comment!");

    // Share post + blocked user cannot like/share uA's post
    const shareA = await networkFeedGroupService.sharePost(uA.user.id, postB.id, {
      content: "Sharing with Cardiology network",
    });
    createdPostIds.push(shareA.id);
    await expectStatus(
      () => networkFeedGroupService.toggleLike(uBlocked.user.id, shareA.id),
      404,
      "Blocked user cannot like blocked peer's post"
    );

    // 4. Specialty Groups & Admin Group Management
    const defaultGroups = await networkFeedGroupService.listGroups(uA.user.id, {});
    assert.ok(defaultGroups.length >= 6, "6 default healthcare specialty groups present");

    const customGroup = await networkFeedGroupService.createAdminGroup(admin.id, {
      name: `Interventional Cardiology ${stamp}`,
      slug: `int-cardio-${stamp}`,
      specialty: "Cardiology",
      description: "Peer discussions on PCI, structural heart disease, and cath lab care.",
      isActive: true,
    });
    createdGroupIds.push(customGroup.id);

    // Non-member blocked from posting in group
    await expectStatus(
      () =>
        networkFeedGroupService.createPost(uA.user.id, {
          content: "Unjoined post",
          groupId: customGroup.id,
        }),
      403,
      "Non-member cannot post in group"
    );

    await networkFeedGroupService.joinGroup(uA.user.id, customGroup.id);
    await networkFeedGroupService.joinGroup(uB.user.id, customGroup.id);

    const groupPost = await networkFeedGroupService.createPost(uA.user.id, {
      content: "Cath lab radial access checklist for fellows.",
      groupId: customGroup.id,
    });
    createdPostIds.push(groupPost.id);

    const groupDetails = await networkFeedGroupService.getGroupDetails(uA.user.id, customGroup.id);
    assert.equal(groupDetails.isJoined, true);
    assert.equal(groupDetails.memberCount, 2);

    await networkFeedGroupService.leaveGroup(uB.user.id, customGroup.id);
    const groupDetailsAfterLeave = await networkFeedGroupService.getGroupDetails(
      uB.user.id,
      customGroup.id
    );
    assert.equal(groupDetailsAfterLeave.isJoined, false);

    // 5. Content Reporting & Admin Moderation + Audit Logs
    const repPost = await networkFeedGroupService.reportContent(uC.user.id, {
      targetType: "POST",
      targetId: postB.id,
      reason: "INAPPROPRIATE_CONTENT",
      description: "Needs moderation review",
    });
    assert.ok(repPost.id);
    await expectStatus(
      () =>
        networkFeedGroupService.reportContent(uC.user.id, {
          targetType: "POST",
          targetId: postB.id,
          reason: "SPAM",
        }),
      409,
      "Duplicate open report prevented"
    );

    await expectStatus(
      () =>
        networkFeedGroupService.moderatePostByAdmin(admin.id, postB.id, {
          status: "HIDDEN",
          moderationReason: "",
        }),
      400,
      "Moderation reason required when hiding post"
    );

    await networkFeedGroupService.moderatePostByAdmin(admin.id, postB.id, {
      status: "HIDDEN",
      moderationReason: "Hidden pending clinical citation verification",
    });

    const feedAfterHide = await networkFeedGroupService.listFeed(uA.user.id, {
      scope: "ALL",
      page: 1,
      limit: 30,
    });
    assert.ok(!feedAfterHide.items.some((p) => p.id === postB.id), "Hidden post absent from feed");

    // Reported author is NOT auto-suspended
    const bAfterReport = await prisma.user.findUniqueOrThrow({ where: { id: uB.user.id } });
    assert.equal(bAfterReport.status, "ACTIVE");

    // Restore post and verify AuditLog exists
    await networkFeedGroupService.moderatePostByAdmin(admin.id, postB.id, {
      status: "PUBLISHED",
    });
    const adminAuditLogs = await prisma.auditLog.findMany({
      where: { actorUserId: admin.id },
    });
    assert.ok(adminAuditLogs.some((l) => l.action === "NETWORK_POST_HIDDEN"));
    assert.ok(adminAuditLogs.some((l) => l.action === "NETWORK_POST_PUBLISHED"));
    assert.ok(adminAuditLogs.some((l) => l.action === "NETWORK_GROUP_CREATED"));

    // Delete post & comment cleanup path
    await networkFeedGroupService.deleteComment(uA.user.id, commentA.id);
    await networkFeedGroupService.deletePost(uB.user.id, postB3.id);

    console.log("ALL PHASE 7 PROFESSIONAL NETWORK TESTS PASSED!");
  } finally {
    // Clean teardown in dependency order
    if (createdPostIds.length > 0) {
      await prisma.networkContentReport.deleteMany({
        where: { postId: { in: createdPostIds } },
      });
      await prisma.networkPost.deleteMany({
        where: { id: { in: createdPostIds } },
      });
    }
    if (createdGroupIds.length > 0) {
      await prisma.networkGroup.deleteMany({
        where: { id: { in: createdGroupIds } },
      });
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
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("PHASE 7 TEST FAILED:", err);
  process.exit(1);
});

