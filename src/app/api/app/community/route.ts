import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { runSweep } from "@/lib/sweep";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/community — événements à venir + groupes + sondages (résultats agrégés). */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;

  await runSweep().catch(() => undefined);

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonOk({ events: [], groups: [], polls: [] });
  const residence = memberships[0]?.logement.residence;
  if (!residence) return jsonOk({ events: [], groups: [], polls: [] });

  const today = new Date().toISOString().slice(0, 10);

  const [events, groups, polls, myInscriptions, myGroups, myPrimaryMembership] = await Promise.all([
    db.evenement.findMany({
      where: { residenceId: residence.id, statut: "ACTIVE", date: { gte: today } },
      orderBy: [{ date: "asc" }, { startMin: "asc" }],
      include: { inscriptions: { select: { userId: true, attended: true } }, author: { select: { name: true } } },
    }),
    db.groupe.findMany({
      where: { residenceId: residence.id },
      orderBy: { createdAt: "desc" },
      include: { membres: { include: { user: { select: { name: true, photo: true } } } } },
    }),
    db.sondage.findMany({
      where: { residenceId: residence.id },
      orderBy: { createdAt: "desc" },
      include: { votes: { include: { logement: { select: { name: true } } } }, author: { select: { name: true } } },
    }),
    db.evenementInscription.findMany({ where: { userId: user.id }, select: { evenementId: true, qrCode: true, attended: true } }),
    db.groupeMembre.findMany({ where: { userId: user.id }, select: { groupId: true } }),
    db.logementMember.findFirst({ where: { userId: user.id, isPrimary: true }, select: { logementId: true } }),
  ]);

  const myInscMap = new Map(myInscriptions.map((i) => [i.evenementId, i]));
  const myGroupSet = new Set(myGroups.map((g) => g.groupId));
  const myLogementId = myPrimaryMembership?.logementId ?? null;

  return jsonOk({
    events: events.map((e) => {
      const mine = myInscMap.get(e.id);
      return {
        id: e.id,
        title: e.title,
        description: e.description,
        category: e.category,
        location: e.location,
        date: e.date,
        startMin: e.startMin,
        endMin: e.endMin,
        capacity: e.capacity,
        createdBy: e.author.name,
        inscriptionsCount: e.inscriptions.length,
        registered: Boolean(mine),
        qrCode: mine?.qrCode ?? null,
        attended: mine?.attended ?? false,
      };
    }),
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      theme: g.theme,
      description: g.description,
      members: g.membres.slice(0, 12).map((m) => ({ name: m.user.name, photo: m.user.photo })),
      membersCount: g.membres.length,
      joined: myGroupSet.has(g.id),
    })),
    polls: polls.map((p) => {
      const options = JSON.parse(p.options) as string[];
      const counts = options.map((_, idx) => p.votes.filter((v) => v.optionIndex === idx).length);
      const myVote = myLogementId ? p.votes.find((v) => v.logementId === myLogementId) : undefined;
      return {
        id: p.id,
        question: p.question,
        options,
        counts,
        totalVotes: p.votes.length,
        statut: p.statut,
        closesAt: p.closesAt?.toISOString() ?? null,
        createdBy: p.author.name,
        votedOptionIndex: myVote ? myVote.optionIndex : null,
        voters: p.votes.map((v) => ({ logementName: v.logement.name, optionIndex: v.optionIndex })),
      };
    }),
  });
}
