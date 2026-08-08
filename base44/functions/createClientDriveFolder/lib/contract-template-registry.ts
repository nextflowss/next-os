export const CONTRACT_TEMPLATE_REGISTRY = Object.freeze({
  next_contract_v1: Object.freeze({
    version: "next_contract_v1",
    structure: "next_contract_structure_v1",
    logoStrategy: "wordmark_v1",
    wordmark: "NEXT.",
  }),
});

export type ContractTemplateVersion = keyof typeof CONTRACT_TEMPLATE_REGISTRY;

export const ACTIVE_CONTRACT_TEMPLATE_VERSION: ContractTemplateVersion = "next_contract_v1";

export function isSupportedContractTemplateVersion(value: unknown): value is ContractTemplateVersion {
  return typeof value === "string" && value in CONTRACT_TEMPLATE_REGISTRY;
}

export function getContractTemplateMetadata(value: unknown) {
  return isSupportedContractTemplateVersion(value) ? CONTRACT_TEMPLATE_REGISTRY[value] : null;
}

