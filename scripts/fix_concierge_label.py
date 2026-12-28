import pathlib

p = pathlib.Path("src/app/api/superadmin/concierge/route.ts")
t = p.read_text()
# Replacer la ligne problématique par une version sans accès indexé potentiellement undefined
lines = t.split("\n")
out = []
for line in lines:
    if "CONCIERGE_STATUS_LABELS.TERMINEE.toLowerCase()" in line:
        out.append('        body: "Votre demande est termin\u00e9e \u2014 n\u2019h\u00e9sitez pas \u00e0 en soumettre une nouvelle.",')
    else:
        out.append(line)
p.write_text("\n".join(out))
print("fixed")
