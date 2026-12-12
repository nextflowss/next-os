// Existing quantities are persisted by the production workflow, not by the modal.
export function newDeliverableQuantityPatch({ isEditing, status }) {
  if (isEditing) return {};
  return {
    controle_entregavel: "individual",
    quantidade_total: 1,
    quantidade_concluida: ["aprovado", "publicado"].includes(status) ? 1 : 0,
  };
}
