/**
 * The mod view's one style sheet: the design system's tokens and parts the page uses (docs/v2/mockups/assets/ds.css)
 * and the mock-up's own (docs/v2/mockups/modview.html), dark by default and light when the device asks for it.
 * A phone below 760 px of window; chat beside everything from 1,240 px (MV-03).
 */
export const MODVIEW_STYLE = `
:root{--bg-0:#0f0d12;--bg-1:#16131a;--bg-2:#1d1a22;--bg-3:#26222d;--bg-4:#312c3a;--line:#332e3c;--line-strong:#463f52;--text:#ece8f1;--text-2:#b4adbf;--text-3:#857e92;--accent:#ff5fa8;--accent-ink:#1a0a12;--accent-soft:rgba(255,95,168,.14);--info:#6fd8ee;--info-soft:rgba(111,216,238,.12);--good:#5fd38d;--good-soft:rgba(95,211,141,.13);--warn:#f2b84b;--warn-soft:rgba(242,184,75,.14);--bad:#ff6b6b;--bad-soft:rgba(255,107,107,.14);--role:#c7a6ff;--role-soft:rgba(185,140,255,.16);--mod-bg:#1f6f43;--mod-ink:#d8ffe8;--vip-bg:#8a2c6b;--vip-ink:#ffe1f3;--sub-bg:#4b3a9a;--sub-ink:#e7e1ff;--scrim:rgba(8,6,12,.62);--r:8px;--r-lg:12px;--ctl:36px;--pad:16px;--gap:12px;--fs:14px;--shadow:0 12px 40px rgba(0,0,0,.5);--font:"Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;--mono:"Cascadia Mono","SF Mono",Consolas,monospace;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg-0:#e9e5ee;--bg-1:#f5f3f8;--bg-2:#fff;--bg-3:#f1eef5;--bg-4:#e6e1ed;--line:#e0dbe8;--line-strong:#cbc4d6;--text:#1d1823;--text-2:#564e63;--text-3:#867e93;--accent:#d6307d;--accent-ink:#fff;--accent-soft:rgba(214,48,125,.1);--info:#0b7f99;--info-soft:rgba(11,127,153,.1);--good:#1c8a4c;--good-soft:rgba(28,138,76,.1);--warn:#a86a00;--warn-soft:rgba(168,106,0,.12);--bad:#c93434;--bad-soft:rgba(201,52,52,.1);--role:#6b3fc4;--role-soft:rgba(107,63,196,.12);--scrim:rgba(40,20,60,.35);--shadow:0 12px 40px rgba(40,20,60,.18);color-scheme:light}}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:var(--bg-1);color:var(--text);font:var(--fs)/1.45 var(--font);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
h1,h2,h3,h4,p{margin:0}h1{font-size:22px;font-weight:650;letter-spacing:-.01em}h2{font-size:17px;font-weight:650}h3{font-size:14px;font-weight:650}
h4{font-size:10.5px;font-weight:650;text-transform:uppercase;letter-spacing:.08em;color:var(--text-3)}
a{color:var(--info);text-decoration:none}a:hover{text-decoration:underline}
button{font:inherit}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--info);outline-offset:2px;border-radius:4px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
.muted{color:var(--text-2)}.dim{color:var(--text-3)}.small{font-size:12px}.num{font-variant-numeric:tabular-nums}.mono{font-family:var(--mono);font-size:.92em}
.brand{font-weight:700;letter-spacing:.32em;font-size:12px;color:var(--accent)}
.row{display:flex;align-items:center;gap:var(--gap)}.row.wrap{flex-wrap:wrap}.row.end{justify-content:flex-end}.row.fit{gap:8px}.row.fit>.btn{flex:1 1 auto}
.col{display:flex;flex-direction:column;gap:var(--gap)}.grow{flex:1 1 0;min-width:0}.spacer{flex:1}
.grid{display:grid;gap:var(--gap)}.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.divider{height:1px;background:var(--line);margin:4px 0}
.label{font-size:12.5px;font-weight:600;color:var(--text-2)}
.i{width:18px;height:18px;flex:none;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;vertical-align:-4px}
.i.sm{width:14px;height:14px;vertical-align:-2px}.i.lg{width:24px;height:24px}.i.xl{width:40px;height:40px;stroke-width:1.4}
.btn{height:var(--ctl);padding:0 14px;display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:var(--r);border:1px solid var(--line-strong);background:var(--bg-3);color:var(--text);font:600 var(--fs) var(--font);cursor:pointer;white-space:nowrap;text-decoration:none;transition:background .12s,border-color .12s}
.btn:hover{background:var(--bg-4);text-decoration:none}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}.btn.primary:hover{filter:brightness(1.08)}
.btn.ghost{background:transparent;border-color:transparent;color:var(--text-2)}.btn.ghost:hover{background:var(--bg-3);color:var(--text)}
.btn.danger{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,transparent);background:var(--bad-soft)}
.btn.sm{height:calc(var(--ctl) - 8px);padding:0 10px;font-size:12.5px}.btn.lg{height:44px;padding:0 22px;font-size:15px}
.btn.icon{width:var(--ctl);padding:0}.btn.icon.sm{width:calc(var(--ctl) - 8px)}
.btn[disabled]{opacity:.45;cursor:not-allowed}.btn.on{background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}
.seg{display:inline-flex;border:1px solid var(--line-strong);border-radius:var(--r);overflow:hidden}
.seg button{height:calc(var(--ctl) - 2px);padding:0 12px;background:transparent;border:0;border-right:1px solid var(--line-strong);color:var(--text-2);font:600 12.5px var(--font);cursor:pointer;white-space:nowrap}
.seg button:last-child{border-right:0}.seg button.on{background:var(--bg-4);color:var(--text)}
.seg.full{display:flex}.seg.full button{flex:1;min-width:0;padding:0 6px}
.input{height:var(--ctl);width:100%;padding:0 12px;border-radius:var(--r);border:1px solid var(--line-strong);background:var(--bg-1);color:var(--text);font:var(--fs) var(--font)}
textarea.input{height:auto;min-height:70px;padding:10px 12px;resize:vertical;line-height:1.4}
.input::placeholder{color:var(--text-3)}.input:focus{outline:none;border-color:var(--info)}
.search{position:relative}.search .i{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--text-3)}.search .input{padding-left:34px}
.switch{position:relative;width:38px;height:22px;flex:none;border-radius:11px;background:var(--bg-4);border:1px solid var(--line-strong);cursor:pointer;padding:0;transition:background .15s}
.switch::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--text-2);transition:transform .15s,background .15s}
.switch.on{background:var(--accent);border-color:var(--accent)}.switch.on::after{transform:translateX(16px);background:#fff}.switch[disabled]{opacity:.45;cursor:not-allowed}
.setting{display:flex;align-items:center;gap:16px;padding:12px 0;border-bottom:1px solid var(--line)}.setting:last-child{border-bottom:0}
.setting .grow>b{display:block;font-weight:600}.setting .grow>span{color:var(--text-2);font-size:12.5px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--text-3);flex:none;display:inline-block}
.dot.good{background:var(--good)}.dot.warn{background:var(--warn)}.dot.bad{background:var(--bad)}.dot.live{background:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:12px;background:var(--bg-3);border:1px solid var(--line);font-size:12px;font-weight:600;color:var(--text-2);white-space:nowrap}
.chip.good{color:var(--good);background:var(--good-soft);border-color:transparent}.chip.warn{color:var(--warn);background:var(--warn-soft);border-color:transparent}
.chip.bad{color:var(--bad);background:var(--bad-soft);border-color:transparent}.chip.accent{color:var(--accent);background:var(--accent-soft);border-color:transparent}
.badge{display:inline-block;font:700 10px var(--font);letter-spacing:.04em;padding:1px 5px;border-radius:4px;background:var(--bg-4);color:var(--text-2);text-transform:uppercase}
.badge.mod{background:var(--mod-bg);color:var(--mod-ink)}.badge.vip{background:var(--vip-bg);color:var(--vip-ink)}.badge.sub{background:var(--sub-bg);color:var(--sub-ink)}.badge.broadcaster{background:var(--accent);color:var(--accent-ink)}
.banner{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:var(--r);border:1px solid var(--line);background:var(--bg-2)}
.banner .grow b{display:block}.banner .grow span{color:var(--text-2);font-size:12.5px}
.banner.info{background:var(--info-soft);border-color:transparent}.banner.info>.i{color:var(--info)}
.banner.warn{background:var(--warn-soft);border-color:transparent}.banner.warn>.i{color:var(--warn)}
.banner.bad{background:var(--bad-soft);border-color:transparent}.banner.bad>.i{color:var(--bad)}
.banner.good{background:var(--good-soft);border-color:transparent}.banner.good>.i{color:var(--good)}
.progress{height:6px;border-radius:3px;background:var(--bg-4);overflow:hidden}.progress>i{display:block;height:100%;width:var(--v,40%);background:var(--accent);border-radius:3px}
.progress.run>i{width:40%;animation:mv-run 1.4s ease-in-out infinite}@keyframes mv-run{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
.avatar{width:32px;height:32px;border-radius:50%;flex:none;display:grid;place-items:center;font-weight:700;font-size:13px;color:#fff;background:#7a4bd0}
.avatar.sm{width:24px;height:24px;font-size:11px}.avatar.lg{width:56px;height:56px;font-size:20px}
.art{border-radius:6px;flex:none;background:linear-gradient(135deg,#3a2a55,#a13d75);display:grid;place-items:center;color:rgba(255,255,255,.7);width:52px;height:52px}
.panel{background:var(--bg-2);border:1px solid var(--line);border-radius:var(--r);display:flex;flex-direction:column;min-height:0;min-width:0;overflow:hidden}
.panel-head{display:flex;align-items:center;gap:10px;padding:0 8px 0 var(--pad);height:calc(var(--ctl) + 8px);flex:none;border-bottom:1px solid var(--line)}.panel-head h3{font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.panel-body{padding:var(--pad);min-height:0}.panel-body.flush{padding:0}
.card{background:var(--bg-2);border:1px solid var(--line);border-radius:var(--r);padding:var(--pad)}
.list{display:flex;flex-direction:column}
.item{display:flex;align-items:center;gap:12px;padding:8px var(--pad);min-height:calc(var(--ctl) + 8px);border-bottom:1px solid var(--line);color:inherit;background:none;border-left:0;border-right:0;border-top:0;font:inherit;text-align:left;width:100%}
.item:last-child{border-bottom:0}button.item,a.item{cursor:pointer}button.item:hover,a.item:hover,.item.on{background:var(--bg-3);text-decoration:none}.item.on{box-shadow:inset 2px 0 0 var(--accent)}
.item .t{font-weight:600}.item .s{color:var(--text-2);font-size:12.5px}
.empty{color:var(--text-2);padding:14px var(--pad);font-size:13px}
.chat-line{padding:3px 12px;display:flex;gap:8px;align-items:baseline;font-size:13.5px;overflow-wrap:anywhere;cursor:pointer;background:none;border:0;color:inherit;text-align:left;width:100%;font-family:inherit}
.chat-line:hover{background:var(--bg-3)}.chat-line time{color:var(--text-3);font-size:11px;font-variant-numeric:tabular-nums;flex:none}
.chat-line .who{font-weight:700}.chat-line.sys{color:var(--text-3);font-style:italic;cursor:default}.chat-line.del .msg{color:var(--text-3);text-decoration:line-through}
.chat-line.first{box-shadow:inset 2px 0 0 var(--info);background:var(--info-soft)}
.key-btn{border-radius:14px;background:var(--bg-3);border:1px solid var(--line-strong);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:11.5px;font-weight:600;color:var(--text-2);cursor:pointer;text-align:center;padding:4px;height:84px;font-family:inherit}
.key-btn .i{width:26px;height:26px;color:var(--text)}.key-btn:active{transform:scale(.96)}
.toast{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;background:var(--bg-4);border:1px solid var(--line-strong);border-radius:var(--r);padding:10px 14px;box-shadow:var(--shadow);max-width:min(380px,calc(100% - 32px));z-index:80;font-weight:600;font-size:13px}
.toast .i{color:var(--good)}
input[type=range]{accent-color:var(--text-2);width:100%}
/* the phone */
.app{height:100vh;height:100dvh;display:flex;flex-direction:column;position:relative;overflow:hidden}
.mtop{flex:none;min-height:56px;display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:1px solid var(--line);background:var(--bg-0)}
.mtop .who{min-width:0;flex:1;display:flex;flex-direction:column;background:none;border:0;padding:0;color:inherit;text-align:left;font:inherit}button.who{cursor:pointer}
.mtop .who b{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mtop .who span{font-size:11.5px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mbody{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:12px;padding:12px}.mbody>*{flex-shrink:0}.mbody.flush{padding:0;gap:0}
.mtabs{flex:none;display:flex;border-top:1px solid var(--line);background:var(--bg-0);padding-bottom:env(safe-area-inset-bottom)}
.mtabs>*{flex:1;min-width:0;height:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;background:none;border:0;color:var(--text-3);font:600 11px var(--font);cursor:pointer;text-decoration:none;position:relative}
.mtabs>.on{color:var(--accent)}.mtabs>*:hover{text-decoration:none}
.pipn{position:absolute;top:7px;left:calc(50% + 6px);min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--accent);color:var(--accent-ink);font-size:10px;display:grid;place-items:center}
.pipn.warn{background:var(--warn);color:#2b1d02}
.mmsg{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px;padding:24px 26px;overflow:auto}
.mmsg p{color:var(--text-2)}.mmsg .btn{width:100%}.mmsg .i.xl{color:var(--text-3)}
.bigbtn{height:52px;font-size:15px;border-radius:12px}
.msgcard{width:min(520px,90%);gap:16px;align-items:center;text-align:center;padding:32px;margin:auto}
.msgcard p{color:var(--text-2)}
.wrapcard{flex:1;display:grid;place-items:center;background:var(--bg-1);overflow:auto;padding:24px 0}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.atile{display:flex;flex-direction:column;gap:4px;padding:12px;border-radius:12px;background:var(--bg-2);border:1px solid var(--line);color:var(--text);text-decoration:none;min-width:0;text-align:left;font:inherit;cursor:pointer}
.atile:hover{border-color:var(--line-strong);text-decoration:none}.atile .i{color:var(--accent)}.atile b{font-size:14px}.atile span{font-size:12px;color:var(--text-3)}
.atile.off{opacity:.55;cursor:default}.atile.off .i{color:var(--text-3)}
.xr{display:inline-flex;align-items:center;height:17px;padding:0 6px;border-radius:4px;font-size:10.5px;font-weight:700;vertical-align:1px;background:var(--bg-4);color:var(--text-2);white-space:nowrap}
.xr.reg{background:var(--info-soft);color:var(--info)}.xr.new{background:var(--good-soft);color:var(--good)}.xr.role{background:var(--role-soft);color:var(--role)}
.xr.big{height:26px;font-size:12px;gap:4px}
.sheet-wrap{position:absolute;inset:0;z-index:20;background:var(--scrim);display:flex;flex-direction:column;justify-content:flex-end}
.sheet{background:var(--bg-2);border-top:1px solid var(--line-strong);border-radius:18px 18px 0 0;padding:16px 16px 18px;display:flex;flex-direction:column;gap:12px;max-height:88%;overflow:auto}
.sheet::before{content:"";width:40px;height:4px;border-radius:2px;background:var(--line-strong);align-self:center;margin-top:-6px;flex:none}
.sheet p{color:var(--text-2);font-size:13px;margin:0}.sheet .btn{height:48px;font-size:14.5px;flex:none}.sheet .btn.sm{height:28px;font-size:12.5px}
.wide-app .sheet-wrap{justify-content:center;align-items:center;padding:24px}.wide-app .sheet{width:min(460px,100%);border:1px solid var(--line-strong);border-radius:var(--r-lg);box-shadow:var(--shadow)}.wide-app .sheet::before{display:none}
.opt{display:flex;align-items:center;gap:8px;height:48px;padding:0 10px;white-space:nowrap;min-width:0;border-radius:10px;background:var(--bg-3);border:1px solid var(--line);font:600 14px var(--font);color:var(--text);cursor:pointer;text-decoration:none;flex:none}
.opt:hover{text-decoration:none;background:var(--bg-4)}.opt .i{color:var(--text-2)}.opt.danger,.opt.danger .i{color:var(--bad)}.opt[disabled]{opacity:.45;cursor:not-allowed}
.wheel{border-radius:50%;position:relative;flex:none;background:var(--bg-4)}
.wheel::after{content:"";position:absolute;inset:38%;border-radius:50%;background:var(--bg-2);border:3px solid var(--bg-1)}
.wheel.off{filter:grayscale(1)}
.ch{display:grid;grid-template-columns:14px minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)}
.ch:last-child{border-bottom:0}.ch .sw{width:14px;height:14px;border-radius:4px}.ch.new{background:var(--good-soft)}.ch .newword{color:var(--good)}
.steps5{display:inline-flex;gap:3px}.steps5 button{width:10px;height:14px;border-radius:3px;background:var(--bg-4);display:inline-block;border:0;padding:0;cursor:pointer}.steps5 button.on{background:var(--accent)}
.held{border:1px dashed var(--warn);background:var(--warn-soft);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;font-size:13px}
.held .row b{color:var(--warn)}
.hrow{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-bottom:1px solid var(--line);font-size:13px}.hrow:last-child{border-bottom:0}.hrow>.i{color:var(--warn);margin-top:1px}.hrow time{color:var(--text-3);font-size:11.5px}
.hrow .i.good{color:var(--good)}.hrow .i.info{color:var(--info)}.hrow .i.bad{color:var(--bad)}
.ctrrow{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line)}.ctrrow:last-child{border-bottom:0}
.ctrrow b{font-size:20px;min-width:44px;text-align:center;font-variant-numeric:tabular-nums}.ctrrow .btn{width:44px;height:40px;padding:0}
.rdm{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-bottom:1px solid var(--line)}.rdm:last-child{border-bottom:0}.rdm .acts{display:flex;gap:6px;flex:none}
.rdm>.i{color:var(--accent)}.rdm>.i.off{color:var(--text-3)}.rdm>.i.warn{color:var(--warn)}.rdm>.i.bad{color:var(--bad)}
.np{display:flex;gap:12px;align-items:center}
.mxrow{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--line)}.mxrow input[type=range]{margin:4px 0 0;height:18px;cursor:pointer;display:block;accent-color:var(--accent)}
.mxrow.muted input[type=range]{opacity:.4}.mxrow .mxmute{flex:none}.mxrow.muted .mxmute{background:var(--bad);color:#fff;border-color:transparent;opacity:1}
.mxrow .val{min-width:42px;text-align:right}.mxrow .ask{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin-top:6px}.mxfoot{padding:10px 14px}
.ro{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;align-items:end}
.ro .nm{font-size:18px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ro .t{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums;text-align:right}
.twobtn{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:8px}.twobtn .btn{height:48px;min-width:0}.twobtn .btn span{overflow:hidden;text-overflow:ellipsis}
.online{display:flex;align-items:center;gap:8px;font-size:13px;padding:6px 0;min-width:0}
.online .t{flex:none;width:40px}
.vtile{background:var(--bg-3);border-radius:8px;padding:8px 10px;min-width:0}.vtile span{display:block;font-size:11px;color:var(--text-3)}.vtile b{font-size:14px}
.lockline{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--text-3);text-align:left}.lockline .i{color:var(--good);margin-top:1px}.lockline .i.info{color:var(--info)}
.pkey-wrap{flex:none;padding:8px 12px;border-top:1px solid var(--line);background:var(--bg-1)}
.pkey{position:relative;overflow:hidden;width:100%;height:50px;border-radius:14px;border:1px solid color-mix(in srgb,var(--bad) 55%,transparent);background:var(--bad-soft);color:var(--bad);font:700 15px var(--font);display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
.pkey::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--v,0%);background:color-mix(in srgb,var(--bad) 40%,transparent)}
.pkey>*{position:relative}
.pkey.on{background:var(--bad);border-color:var(--bad);color:var(--accent-ink);justify-content:flex-start;padding:0 6px 0 16px;cursor:default}.pkey.on>span{flex:1;text-align:left}.pkey.on .btn{height:38px}
.pkey64{margin:10px 2px 0;height:38px;border-radius:10px;border:1px solid color-mix(in srgb,var(--bad) 55%,transparent);background:var(--bad-soft);color:var(--bad);font:700 13px var(--font);display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;flex:none;position:relative;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
.pkey64::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--v,0%);background:color-mix(in srgb,var(--bad) 40%,transparent)}.pkey64>*{position:relative}
.pkey64.on{background:var(--bad);color:var(--accent-ink);border-color:var(--bad)}
.plines{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:12.5px;color:var(--text-2)}
.note64{border:1px solid var(--line);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;font-size:13px;background:var(--bg-1);overflow-wrap:anywhere}
.note64 .by{font-size:11.5px;color:var(--text-3)}.note64.mod{border-color:color-mix(in srgb,var(--info) 45%,transparent)}.note64.mod .by{color:var(--info)}
.linkish{background:none;border:0;padding:0;color:var(--info);font:inherit;cursor:pointer}
.hist{display:flex;gap:10px;align-items:flex-start;padding:9px 12px;border-bottom:1px solid var(--line);font-size:13px}.hist:last-child{border-bottom:0}
.hist>.i{color:var(--text-3);margin-top:1px}.hist>.i.accent{color:var(--accent)}.hist>.i.info{color:var(--info)}.hist>.i.good{color:var(--good)}.hist time{display:block;font-size:11.5px;color:var(--text-3)}
.qrow{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-bottom:1px solid var(--line);font-size:13.5px}.qrow:last-child{border-bottom:0}
.qrow .n{font:700 12px var(--mono);color:var(--text-3);width:40px;flex:none;padding-top:2px}.qrow .s{font-size:11.5px;color:var(--text-3)}
.wchips{display:flex;flex-wrap:wrap;gap:6px}.wchips span{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 4px 0 10px;border-radius:14px;background:var(--bg-3);border:1px solid var(--line);font-size:13px}
.wchips button{background:none;border:0;padding:2px;color:var(--text-3);cursor:pointer;display:grid;place-items:center}
.dkeys{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.chanrow{display:flex;gap:12px;align-items:center;padding:12px;border-bottom:1px solid var(--line);color:inherit;text-decoration:none;background:none;border-left:0;border-right:0;border-top:0;width:100%;font:inherit;text-align:left;cursor:pointer}
.chanrow:last-child{border-bottom:0}.chanrow:hover{background:var(--bg-3);text-decoration:none}.chanrow.on{background:var(--accent-soft)}
.poll{display:flex;flex-direction:column;gap:6px}
.poll .bar{position:relative;height:34px;border-radius:8px;background:var(--bg-3);overflow:hidden;display:flex;align-items:center;padding:0 10px;font-size:13px}
.poll .bar::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--v);background:var(--accent-soft);border-right:2px solid var(--accent)}.poll .bar>*{position:relative}.poll .bar b{margin-left:auto}
.composer{border-top:1px solid var(--line);padding:10px;display:flex;gap:8px;flex:none;background:var(--bg-0)}
/* the computer */
.mv{display:grid;grid-template-columns:220px minmax(0,1fr) 380px;flex:1;min-height:0;position:relative}
.mv.nochat{grid-template-columns:220px minmax(0,1fr)}
.mnav{background:var(--bg-0);border-right:1px solid var(--line);padding:12px 8px;display:flex;flex-direction:column;gap:2px;min-width:0;overflow:auto}
.mnav a{display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:var(--r);color:var(--text-2);font-weight:600;font-size:13px;text-decoration:none;white-space:nowrap;flex:none}
.mnav a:hover{background:var(--bg-3);color:var(--text)}
.mnav a.on{background:var(--accent-soft);color:var(--accent)}.mnav a .chip{margin-left:auto;height:18px;font-size:10.5px;padding:0 6px}
.mnav h4{padding:10px 10px 4px}
.mnav .chan{display:flex;gap:10px;align-items:center;padding:6px 8px 12px;border-bottom:1px solid var(--line);margin-bottom:8px;min-width:0;background:none;border-left:0;border-right:0;border-top:0;color:var(--text);font:inherit;text-align:left;cursor:pointer;width:100%;flex:none}
.mnav .chan .t{min-width:0;display:flex;flex-direction:column;flex:1}.mnav .chan .t b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mnav .chan .t span{font-size:11.5px;color:var(--text-3)}
.mnav .me{margin-top:auto;border-top:1px solid var(--line);padding:10px 8px 2px;display:flex;gap:10px;align-items:center;font-size:12.5px;min-width:0;flex:none}
.mmain{overflow:auto;padding:22px 26px;min-width:0;display:flex;flex-direction:column;gap:16px}.mmain>*{flex-shrink:0}
.mmain.flush{padding:0;gap:0;flex-direction:row}
.mchat{border-left:1px solid var(--line);background:var(--bg-2);display:flex;flex-direction:column;min-height:0;min-width:0}
.mchat .chat{flex:1;min-height:0;overflow:auto;padding:6px 0}
.chatcol{flex:1;min-width:0;display:flex;flex-direction:column}.chatcol .chat{flex:1;overflow:auto;padding:6px 0;min-height:0}
.cardside{width:340px;flex:none;border-left:1px solid var(--line);background:var(--bg-2);padding:16px;display:flex;flex-direction:column;gap:12px;overflow:auto}
.g2c{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
.g3c{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.wed{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:center}
.chanmenu{position:absolute;z-index:30;left:8px;top:72px;width:300px;background:var(--bg-3);border:1px solid var(--line-strong);border-radius:10px;box-shadow:var(--shadow);padding:6px}
.mv18{display:flex;gap:12px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line);flex:none}
.mv18 .grow b{display:block}.mv18 .grow span{color:var(--text-2);font-size:12.5px}
.offline-note{color:var(--text-3);font-size:12px}
/* the page's own */
.mbody.flush>.chat{flex:1 1 0;min-height:0;overflow:auto;padding:6px 0}
.flush-banners{padding:10px 12px 0;gap:8px}
.waitcard{padding:10px 12px;gap:10px;border:1px solid var(--line);border-radius:var(--r);background:var(--bg-2)}.waitcard:last-child{border-bottom:1px solid var(--line)}
.msgcard .btn.signin{width:280px}.msgcard .lockline{max-width:440px}
.listcard{align-items:stretch;text-align:left;padding:0 0 16px;overflow:hidden}.listcard>.mtop{border-radius:var(--r) var(--r) 0 0}.listcard>:not(.mtop){margin:0 16px}
.linkrow{display:flex;flex-direction:column;align-items:flex-start;background:none;border:0;padding:0;color:inherit;font:inherit;text-align:left;cursor:pointer}.linkrow b{font-weight:600}.linkrow span{color:var(--text-2);font-size:12.5px}
.btn.textlink{background:none;border:0;padding:0;height:auto;min-height:0;box-shadow:none;color:var(--info);font-weight:400}.btn.textlink:hover{text-decoration:underline}
.panel-body.tight{gap:10px}.panel-body.editor{gap:12px}
textarea.input.titlebox{min-height:60px}
.art.cat{width:30px;height:40px;background:linear-gradient(135deg,#2a5a3a,#6fa86b)}.art.raid{width:56px;height:34px;background:linear-gradient(135deg,#3a3a6a,#6b7bff)}
.wchips span button .i{width:12px;height:12px}
.xr.big button{margin-left:4px;display:inline-grid;place-items:center;color:inherit}.xr.big .i{width:12px;height:12px}
.chat-line .xr,.chat-line .badge{margin-right:0}
.mv18 .avatar{flex:none}
.atile[aria-disabled=true]{cursor:default}
.gbig{display:flex;align-items:baseline;gap:8px}.gbig b{font-size:30px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}.gbig span{color:var(--text-2);font-size:13px}
.ent{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;background:var(--bg-1)}.ent.flat{border:0;border-radius:0}
.ent>div{display:flex;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--line);font-size:13.5px}.ent>div:last-child{border-bottom:0}
.ent .h{margin-left:auto;color:var(--text-3);font-size:12px;white-space:nowrap}.ent .no{color:var(--text-3)}.ent .no s{text-decoration:line-through}
.win{display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:12px;border:1px solid var(--accent);background:var(--accent-soft)}
.win .who{display:flex;gap:10px;align-items:center}.win .who b{font-size:18px;overflow-wrap:anywhere}
.ring{--v:100%;width:50px;height:50px;border-radius:50%;background:conic-gradient(var(--accent) 0 var(--v),var(--bg-4) var(--v) 100%);display:grid;place-items:center;flex:none}
.ring b{width:40px;height:40px;border-radius:50%;background:var(--bg-2);display:grid;place-items:center;font-size:12.5px!important;font-variant-numeric:tabular-nums}
.ring.out{background:var(--bad-soft)}
.gform{display:flex;flex-direction:column;gap:10px}.gform .two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
@media (max-width:1119px){.g2c{grid-template-columns:minmax(0,1fr)}.g3c{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:1239px){.mv{grid-template-columns:200px minmax(0,1fr)}.mv>.mchat{display:none}.cardside{width:300px}}
noscript p{padding:24px;text-align:center;color:var(--text-2)}
`;
