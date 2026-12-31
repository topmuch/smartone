import { rebuildScanChain } from "@/core/scan-journal";
const n = await rebuildScanChain("cmya1xv2200cjmlfo1bnjtlgk");
console.log("chaîne reconstruite:", n, "lignes");
process.exit(0);
