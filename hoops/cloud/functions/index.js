// Brier Stats cloud job (0.40.0, Kevin 2026-12-04): every 5 minutes, a decided game in its last period that every device
// has left alone goes final, with the same rules as the app (hoops/index.html, "auto-final"). See ../DEPLOY.md.
const {onSchedule} = require("firebase-functions/v2/scheduler");
const {logger} = require("firebase-functions");
const admin = require("firebase-admin");
const {run} = require("./autofinal");
admin.initializeApp();

exports.brierAutoFinal = onSchedule({schedule:"every 5 minutes", timeZone:"America/Chicago", region:"us-central1",
  memory:"256MiB", timeoutSeconds:120, maxInstances:1, retryCount:0}, async () => {
  const out = await run(admin.firestore(), {fetch:globalThis.fetch});
  if(out.finals.length || out.stuckChanged) logger.info("Brier Stats auto-final", out);
});
