// Lightweight stub for optional mermaid dynamic import inside @wenyan-md/core.
// WeChat Official Accounts strip complex SVG foreignObject diagrams, so mermaid is not enabled in the MV3 bundle.
export default {
  initialize() {
    // no-op
  },
  async render() {
    return { svg: '' };
  },
};
