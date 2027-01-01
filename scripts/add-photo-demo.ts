// Ajoute une photo (générée) à l'élève démo Fatou pour démontrer le filigrane école.
import { execSync } from "child_process";
import { readFileSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { readFileSync as rf } from "fs";

const db = new PrismaClient();
const S = JSON.parse(rf("/tmp/school-demo.json", "utf8"));

// Portrait simple : visage stylisé
execSync(
  `ffmpeg -y -f lavfi -i "color=c=0xfde68a:s=400x400:d=1" -vf "` +
    `drawbox=x=150:y=90:w=100:h=110:color=0x92400e:t=fill,` +
    `drawbox=x=140:y=70:w=120:h=50:color=0x1f2937:t=fill,` +
    `drawbox=x=110:y=210:w=180:h=160:color=0x065f46:t=fill,` +
    `drawtext=text='':fontcolor=black` +
    `" -frames:v 1 -q:v 4 /tmp/eleve-photo.jpg -loglevel error`
);
const dataUrl = `data:image/jpeg;base64,${readFileSync("/tmp/eleve-photo.jpg").toString("base64")}`;

const fatou = await db.eleve.findFirst({
  where: { organisationId: S.orgId, firstName: "Fatou", sexe: "F" },
  select: { id: true, firstName: true },
});
if (fatou) {
  await db.eleve.update({ where: { id: fatou.id }, data: { photoUrl: dataUrl } });
  console.log(`Photo ajoutée à ${fatou.firstName} (${fatou.id})`);
} else {
  console.log("Fatou introuvable");
}
await db.$disconnect();
