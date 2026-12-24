import { isSjtuModelEndpoint, loadZhiyuanOverrides, type CloudChannel, type ZhiyuanLocalOverrides } from './cloud/cloudApi';

export type ChatModelSelection =
  | { source: 'sjtu'; channel: CloudChannel }
  | { source: 'custom'; model: string; effort?:import('./cloud/cloudApi').Effort|'auto'; thinkingEnabled?: boolean };

export function customChatModelIds(config?: ZhiyuanLocalOverrides): string[] {
  return [...new Set([config?.customModel, ...(config?.modelIds || [])].filter((id): id is string => Boolean(id?.trim())))];
}

export function pickCustomChatModel(config: ZhiyuanLocalOverrides, _question: string, hasImages: boolean): string | undefined {
  const ids = customChatModelIds(config);
  const metadata = new Map(config.modelCatalog?.map(model => [model.id, model]));
  const profile = (id: string) => config.modelProfiles?.[id];

  if (hasImages) {
    const vision = config.visionModel;
    if (vision && profile(vision)?.vision !== false) return vision;
    const available = ids.filter(id => profile(id)?.vision !== false);
    return available.find(id => (profile(id)?.vision ?? metadata.get(id)?.supports_vision ?? /vision|(?:^|[-/])vl(?:$|[-0-9])/i.test(id)) === true)
      || available[0] || ids[0];
  }

  return ids[0];
}

export function getChatModelConfig(selection?: ChatModelSelection) {
  const active = loadZhiyuanOverrides();
  if (!selection) return active;
  const selected = loadZhiyuanOverrides(selection.source);
  if (!selected || (selection.source === 'sjtu') !== isSjtuModelEndpoint(selected.baseUrl)) return undefined;
  const profile = selection.source === 'custom' ? selected.modelProfiles?.[selection.model] : undefined;
  const modelProfiles = selection.source === 'custom' && selection.effort !== undefined &&
      (profile?.thinkingProtocol==='openai' || ((!profile || profile.thinkingProtocol==='provider') &&
       selected.modelCatalog?.some(item=>item.id===selection.model && item.reasoning_efforts?.length)))
    ? {...selected.modelProfiles,[selection.model]:{...profile,thinkingProtocol:'openai' as const,
        thinkingEnabled:selection.effort!=='none',effort:selection.effort}} as ZhiyuanLocalOverrides['modelProfiles']
    : selection.source === 'custom' && profile && selection.thinkingEnabled !== undefined
    ? { ...selected.modelProfiles, [selection.model]: { ...profile, thinkingEnabled: selection.thinkingEnabled } }
    : selected.modelProfiles;
  return { ...selected, accessPin: active.accessPin || selected.accessPin, modelProfiles };
}
