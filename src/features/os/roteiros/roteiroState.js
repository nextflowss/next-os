export function hasExistingRoteiro(piece = {}, linkedConversation = null) {
  return Boolean(
    piece.roteiro_conversa_id
    || piece.roteiro_id
    || piece.roteiros_ia
    || linkedConversation?.possui_roteiros
  );
}
