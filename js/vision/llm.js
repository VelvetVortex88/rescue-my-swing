// Multimodal LLM adapter (hook). Send P1-P8 key frames as images to a vision model with a
// prompt asking for joint estimates in the app's skeleton format, or for direct fault
// judgements. Provide window.GolfLLM = { async estimate(images, ctx) -> frames[] } to enable.
// Keep API keys on a server you control; never ship them in this page.
export const LLMProvider = {
  id: 'llm', name: 'Multimodal LLM (connect)',
  isAvailable: () => !!(window.GolfLLM && window.GolfLLM.estimate),
  async analyze(ctx) {
    const frames = await window.GolfLLM.estimate(ctx.keyImages || [], ctx);
    return { frames, fps: 30, duration: frames.at(-1)?.t || 0, ball: [0, 0, 0.8], hasClub: ctx.mode !== 'indoor-free', world: true, synthetic: false };
  },
};
