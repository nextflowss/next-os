export const PREMIUM_PROPOSAL_CSS = `
* { box-sizing: border-box; }
body.proposal-pdf { color:#281D32; font-family: Arial, Helvetica, sans-serif; background:#fff; }
.proposal-print-page { width:794px; height:1100px; display:flex; flex-direction:column; overflow:hidden; position:relative; background:#fff; }
.brand-strip { height:7px; flex:0 0 7px; background:linear-gradient(90deg,#ff14ae 0%,#872bff 53%,#00e6db 100%); }
.cover { flex:0 0 auto; min-height:238px; padding:27px 45px 23px; position:relative; overflow:hidden; color:#fff; border:none;
  background:radial-gradient(circle at 84% 24%,rgba(0,230,218,.26) 0,rgba(0,230,218,0) 32%),radial-gradient(circle at 68% 93%,rgba(240,0,194,.31) 0,rgba(240,0,194,0) 39%),linear-gradient(120deg,#171022,#2D143A 62%,#21152F);
  -webkit-print-color-adjust:exact; print-color-adjust:exact;
}
.cover::after { content:''; position:absolute; width:248px; height:248px; border:1px solid rgba(255,255,255,.12); border-radius:50%; right:-50px; top:104px; pointer-events:none; }
.topbar { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; position:relative; z-index:1; }
.brand { display:flex; align-items:center; gap:12px; min-width:0; }
.logo-wrap { width:99px; min-height:48px; padding:10px; display:flex; align-items:center; justify-content:center; border-radius:12px; background:#fff; box-shadow:0 12px 32px rgba(0,0,0,.15); border:0; flex:0 0 auto; }
.logo { max-width:85px; max-height:38px; object-fit:contain; }
.tag { color:#56fff0; font-size:10.5px; letter-spacing:2.6px; font-weight:800; text-transform:uppercase; }
.company { font-size:11px; color:#EAE2F0; font-weight:650; margin-top:6px; overflow-wrap:anywhere; }
.date-card { width:195px; min-width:188px; flex:0 0 195px; max-width:195px; padding:10px 15px; border:1px solid rgba(255,255,255,.22); border-radius:13px; background:rgba(255,255,255,.075);
  text-align:right; font-size:10px; line-height:1.6; color:#D9CDDE; box-shadow:0 12px 28px rgba(12,5,30,.13); overflow-wrap:anywhere; }
.date-card strong { color:#fff; font-size:11px; }
.cover h1 { position:relative; z-index:1; margin:25px 0 6px; max-width:690px; font-size:34px; line-height:1.13; font-weight:900; letter-spacing:-1.1px; color:#fff; }
.cover p { position:relative; z-index:1; margin:7px 0 0; max-width:640px; color:#E8DBEF; font-size:13.4px; line-height:1.45; }
.cover-kicker { position:relative; z-index:1; margin-top:16px; display:flex; align-items:center; gap:9px; text-transform:uppercase; color:#60F5E9; font-size:10.6px; letter-spacing:1.5px; font-weight:800; }
.cover-kicker::before { content:''; width:27px; height:3px; border-radius:2px; background:#FF35C4; }
.proposal-page-running-head { flex:0 0 63px; display:flex; align-items:center; justify-content:space-between; padding:0 44px; border-bottom:1px solid #E7E0ED;
  background:linear-gradient(90deg,#FCF8FF 0%,#FFFFFF 100%); color:#78668A; font-size:10px; letter-spacing:1.25px; font-weight:750; }
.proposal-page-running-head span:first-child { color:#9031B5; }
.proposal-page-body { flex:1 1 auto; min-height:0; display:flow-root; overflow:visible; padding:19px 45px 12px; }
.proposal-page-body > :first-child { margin-top:0; }
.proposal-facts { display:grid; grid-template-columns:1fr 1fr; gap:12px 19px; margin:0 0 23px; padding:17px 18px; border:1px solid #E8E0F1;
  background:linear-gradient(116deg,#FAF6FF 0%,#FFF 100%); border-radius:14px; box-shadow:0 9px 27px rgba(76,32,101,.055); }
.proposal-fact { min-width:0; font-size:12.7px; line-height:1.45; color:#4B4054; overflow-wrap:anywhere; }
.proposal-fact strong { color:#2D2039; }
.proposal-heading { display:flex; align-items:baseline; gap:16px; margin:17px 0 10px; padding:0 0 9px; border:0; border-bottom:1px solid #E7DFEA; border-radius:0; background:none; color:#25182F; line-height:1.24; }
.proposal-heading .section-index { font-size:31px; color:#AC24BA; font-weight:900; letter-spacing:-1px; line-height:1; flex:none; }
.proposal-heading .section-title { font-size:21px; font-weight:850; letter-spacing:-.35px; }
.proposal-heading.section-investment { border-bottom:2px solid #B44EC7; }
.proposal-heading.section-closing { border-bottom:2px solid #23C5C6; }
.proposal-heading.section-closing .section-index { color:#19B8B4; }
.proposal-page-body h3 { margin:17px 0 6px; font-size:14.6px; line-height:1.35; font-weight:800; color:#3A234D; }
.proposal-page-body p { margin:5px 0 7px; color:#4B4353; line-height:1.52; font-size:13.8px; widows:3; orphans:3; }
.proposal-page-body strong { color:#2F1D3D; font-weight:800; }
.proposal-page-body ul, .proposal-page-body ol { margin:6px 0 9px; padding-left:23px; }
.proposal-page-body li { color:#4B4353; margin:3px 0; line-height:1.48; font-size:13.7px; }
.proposal-page-body li::marker { color:#B425B6; font-weight:700; }
.proposal-table { border-spacing:0; border-collapse:separate; width:100%; border:1px solid #E6DDED; border-radius:12px; overflow:hidden; font-size:12.2px; margin:13px 0 16px;
  background:#fff; box-shadow:0 6px 24px rgba(46,20,73,.045); table-layout:auto; break-inside:auto; }
.proposal-table thead { background:#EFE5F7; }
.proposal-table th { padding:9px 11px; color:#554269; font-size:10.4px; line-height:1.3; letter-spacing:.5px; text-align:left; font-weight:800; text-transform:uppercase; border-bottom:1px solid #E3D6EB; }
.proposal-table td { padding:8px 11px; border-bottom:1px solid #EEE8F2; color:#42364B; line-height:1.38; vertical-align:top; overflow-wrap:anywhere; }
.proposal-table tr:last-child td { border-bottom:none; }
.proposal-table tbody tr:nth-child(even) td { background:#FBF8FD; }
.proposal-table[data-columns='4'] th:nth-child(1) { width:22%; }
.proposal-table[data-columns='4'] th:nth-child(2) { width:25%; }
.proposal-table[data-columns='4'] th:nth-child(3) { width:34%; }
.proposal-table[data-columns='4'] th:nth-child(4) { width:19%; }
.proposal-table[data-role='timeline'] th:nth-child(1) { width:23%; }
.proposal-table[data-role='timeline'] th:nth-child(3) { width:20%; }
.proposal-table[data-role='timeline'] tbody td:first-child { font-weight:750; color:#59276D; }
.proposal-table[data-role='timeline'] th { padding-top:7px; padding-bottom:7px; }
.proposal-table[data-role='timeline'] td { padding-top:4px; padding-bottom:4px; }
.proposal-investment-module .proposal-heading { margin-top:9px; margin-bottom:6px; padding-bottom:6px; }
.proposal-investment-module .proposal-heading .section-index { font-size:26px; }
.proposal-investment-module .proposal-heading .section-title { font-size:20px; }
.proposal-investment-module p { margin:3px 0 5px; font-size:13.4px; }
.proposal-investment-module .proposal-table { margin-top:8px; margin-bottom:7px; }
.proposal-investment-module .proposal-table th { padding-top:7px; padding-bottom:7px; }
.proposal-investment-module .proposal-table td { padding-top:7px; padding-bottom:7px; }
.proposal-table[data-role='investment'] tbody tr.proposal-total-row td { background:linear-gradient(90deg,#2F143E 0%,#3A1B4B 100%); color:#fff; font-weight:850; font-size:13px; padding:10px 12px; }
.proposal-table[data-role='investment'] tbody tr.proposal-total-row strong { color:#fff; }
.proposal-table[data-role='investment'] tbody tr.proposal-total-row td:last-child { color:#64F3E7; font-weight:900; font-size:15px; }
.proposal-closing-panel { padding:19px 21px 21px; border:1px solid #E6D9EF; border-top:4px solid #31D2D0; border-radius:14px; margin:20px 0 14px;
  background:linear-gradient(118deg,#F7FAFF 0%,#FFF 74%); box-shadow:0 8px 26px rgba(32,18,57,.055); }
.proposal-closing-panel .proposal-heading { margin:0 0 11px; border:0; padding:0; }
.proposal-closing-panel p:last-child { margin-bottom:0; }
.proposal-page-body hr { margin:14px 0; border:0; border-top:1px solid #E9E2ED; }
`;
