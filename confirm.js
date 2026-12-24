// Shared confirmation dialog: the page button and the agent's irreversible
// apply_repairs action both ask here before anything changes.
export function confirmApply(check) {
  return new Promise(resolve => {
    const dialog = document.getElementById("confirm-dialog");
    document.getElementById("confirm-body").textContent =
      `Health score ${check.beforeScore} → ${check.afterScore}. ` +
      `Rows ${check.rowsBefore} → ${check.rowsAfter}. This replaces the table on this page; ` +
      `your original file is untouched.`;
    document.getElementById("confirm-details").innerHTML =
      check.details.map(d => `<li>${d.replace(/[&<>"]/g, "")}</li>`).join("");
    const done = value => { dialog.close(); cleanup(); resolve(value); };
    const onApply = () => done(true);
    const onKeep = () => done(false);
    const onCancel = () => { cleanup(); resolve(false); };
    function cleanup() {
      document.getElementById("confirm-apply").removeEventListener("click", onApply);
      document.getElementById("confirm-keep").removeEventListener("click", onKeep);
      dialog.removeEventListener("cancel", onCancel);
    }
    document.getElementById("confirm-apply").addEventListener("click", onApply);
    document.getElementById("confirm-keep").addEventListener("click", onKeep);
    dialog.addEventListener("cancel", onCancel);
    dialog.showModal();
    document.getElementById("confirm-keep").focus();
  });
}
