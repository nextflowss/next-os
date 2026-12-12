import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
const css=readFileSync("src/index.css","utf8");
const policy=css.slice(css.indexOf("/* Next OS — system de densidade visual v2."));
const root=postcss.parse(policy);
const luminance=(rgb)=>rgb.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
describe("Next OS visual system v2",()=>{
  it("keeps all new styles scoped to the OS and its portals",()=>{
    expect(policy.length).toBeGreaterThan(1000);
    root.walkRules(rule=>{
      for (const selector of rule.selectors) expect(selector).toMatch(/\.os-app-shell|body:has\(\.os-app-shell\)/);
    });
    expect(policy).not.toMatch(/--next-pink\s*:/);
  });
  it("retains the original pink fill with accessible ink and a focus ring",()=>{
    expect(css).toContain("--next-pink: 315 85% 55%");
    expect(policy).toContain("--os-primary-ink: #170b16");
    expect(contrast([238,43,189],[23,11,22])).toBeGreaterThanOrEqual(4.5);
    expect(contrast([224,40,178],[23,11,22])).toBeGreaterThanOrEqual(4.5);
    expect(policy).toContain("outline: 2px solid var(--os-focus-ring)");
    expect(policy).toContain(".os-ai-composer-row:focus-within");
  });
  it("does not squeeze narrow screens or remove scroll/accessibility",()=>{
    expect(policy).toContain("@media (max-width: 390px)");
    expect(policy).toContain("repeat(2,minmax(0,1fr))");
    expect(policy).toContain("font-size: 16px");
    expect(policy).toContain("min-height: 2.75rem");
    expect(policy).not.toMatch(/overflow\s*:\s*hidden|touch-action\s*:\s*none|pointer-events\s*:\s*none/);
  });
});
