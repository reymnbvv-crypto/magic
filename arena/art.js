const TAU = Math.PI * 2;
const glyphs = {
  crest: "M16 1 29 16 16 31 3 16Z M16 5 24 16 16 27 8 16Z M20 9C13 8 10 16 14 21C17 24 21 22 23 20C18 21 13 14 20 9Z M1 16H7 M25 16H31",
  swords: "M5 3 10 5 24 20 21 23 6 9Z M25 3 21 5 16 11 M11 17 7 21 10 24 14 20 M4 19 12 27 M20 26 27 19 M7 24 3 29 M23 24 28 29",
  book: "M3 6Q10 4 16 9Q22 4 29 6V25Q22 23 16 27Q10 23 3 25Z M16 9V27 M6 10Q10 9 13 12 M20 12 26 10",
  sliders: "M4 8H13 M19 8H28 M4 16H6 M12 16H28 M4 24H19 M25 24H28 M13 5H19V11H13Z M6 13H12V19H6Z M19 21H25V27H19Z",
  sound: "M4 13H10L17 7V25L10 19H4Z M21 11Q26 16 21 21 M24 7Q33 16 24 25",
  muted: "M4 13H10L17 7V25L10 19H4Z M21 12 28 20 M28 12 21 20",
  help: "M29 16A13 13 0 1 1 3 16A13 13 0 1 1 29 16Z M11 12Q12 6 18 8Q24 11 18 16Q15 18 16 20 M16 24V25",
  compass: "M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16Z M22 9 18 18 10 23 14 14Z M16 1V4 M31 16H28 M16 28V31 M1 16H4",
  north: "M16 2 22 16 16 13 10 16Z M16 13V28 M5 21H27 M16 31V29",
  location: "M16 29C14 23 6 18 6 12A10 10 0 1 1 26 12C26 18 18 24 16 29Z M20 12A4 4 0 1 1 12 12A4 4 0 1 1 20 12Z",
  rune: "M16 2 27 16 16 30 5 16Z M16 7V25 M10 16 16 11 22 16 16 21Z",
  keys: "M3 8H29V24H3Z M7 12H9 M13 12H15 M19 12H21 M24 12H26 M7 16H9 M13 16H15 M19 16H21 M11 20H24",
  pause: "M10 7V25 M21 7V25", close: "M7 7 25 25 M25 7 7 25",
  sun_orb: "M16 3V7 M16 25V29 M3 16H7 M25 16H29 M7 7 10 10 M22 22 25 25 M7 25 10 22 M22 10 25 7 M22 16A6 6 0 1 1 10 16A6 6 0 1 1 22 16Z M16 12 19 16 16 20 13 16Z",
  field: "M16 2 29 25H3Z M16 7 24 22H8Z M16 29 5 10H27Z M16 12 20 16 16 20 12 16Z",
  star: "M16 2 19 12 28 16 19 19 16 30 13 20 4 16 13 13Z M5 5 13 12 M21 21 26 27 M25 6 22 10 M6 25 10 21",
  ward: "M16 3Q21 7 27 7L25 19Q22 25 16 29Q10 25 7 19L5 7Q11 7 16 3Z M16 7V24 M9 11Q13 11 16 8Q19 11 23 11",
  guide: "M3 23Q13 6 21 12Q28 17 23 22Q18 27 13 21 M4 27Q14 12 19 15 M22 3 24 7 29 8 25 11 24 15 21 11 17 9 21 7Z",
  scatter: "M4 26 14 6 M6 28 22 10 M9 29 28 18 M11 7 16 3 15 9 M20 10 24 7 23 12 M26 17 30 15 28 20",
  gates: "M3 25V10L9 4 15 10V25Z M18 24V13L23 8 29 13V24Z M8 17H23 M20 14 24 17 20 20"
};

export function paintGlyphs(root = document) {
  for (const el of root.querySelectorAll("i[data-glyph]")) {
    const key = el.dataset.glyph;
    if (el.dataset.painted === key) continue;
    el.dataset.painted = key;
    el.setAttribute("aria-hidden", "true");
    const c = document.createElement("canvas");
    c.width = c.height = 80;
    const ctx = c.getContext("2d"); ctx.scale(2.5, 2.5);
    ctx.strokeStyle = getComputedStyle(el).color; ctx.lineWidth = key === "crest" ? 1.3 : 1.7;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.stroke(new Path2D(glyphs[key] || glyphs.rune)); el.replaceChildren(c);
  }
}

function disc(g, x, y, r, fill, line) {
  g.beginPath(); g.arc(x, y, r, 0, TAU);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (line) { g.strokeStyle = line; g.stroke(); }
}
function polygon(g, points, fill, line) {
  g.beginPath(); points.forEach(([x,y],i) => i ? g.lineTo(x,y) : g.moveTo(x,y)); g.closePath();
  g.fillStyle = fill; g.fill();
  if (line) { g.strokeStyle = line; g.stroke(); }
}
function glow(g, x, y, r, color) {
  const grad = g.createRadialGradient(x,y,0,x,y,r);
  grad.addColorStop(0,color); grad.addColorStop(1,"transparent"); disc(g,x,y,r,grad);
}
function pillar(g, o) {
  const oct = (cx,cy,r) => Array.from({length:8},(_,i)=>[cx+Math.cos((i+.5)*TAU/8)*r,cy+Math.sin((i+.5)*TAU/8)*r*.81]);
  const {x,y,r}=o; glow(g,x+.27,y+.32,r*1.6,"#020607e8");
  g.lineWidth=.045;
  polygon(g,oct(x,y+.09,r*1.14),"#394648","#929080");
  polygon(g,oct(x,y-.05,r),"#364344","#5d6863");
  const bottom=oct(x,y-.05,r*.82), top=oct(x-.02,y-.58,r*.82);
  for (let i=0;i<8;i++) {
    const j=(i+1)%8;
    polygon(g,[bottom[i],bottom[j],top[j],top[i]],["#465353","#263334","#394444","#5a6661","#626d64","#59635b","#586560","#53615a"][i]);
  }
  polygon(g,oct(x-.02,y-.59,r*.94),"#677670","#a2997b");
  polygon(g,oct(x-.02,y-.61,r*.70),"#50615d","#838975");
  g.strokeStyle="#8c927a";g.beginPath();g.moveTo(x-.34,y-.56);g.lineTo(x-.10,y-.61);g.lineTo(x+.01,y-.52);g.lineTo(x+.22,y-.72);g.stroke();
}
function actor(g,a,now) {
  const player=a.id==="player", adept=a.id==="adept";
  const accent=player?"#a5e2df":adept?"#cfb2ed":"#eab679";
  const cloth=player?"#315968":adept?"#443450":"#514832";
  g.save();g.translate(a.x,a.y);g.lineWidth=.045;
  g.fillStyle="#03070988";g.beginPath();g.ellipse(.08,.12,.5,.27,0,0,TAU);g.fill();
  disc(g,0,.03,.44,null,player?"#9cd8cdaf":"#d49b79a3");
  const bob=Math.sin(now*3+a.x)*.025;
  g.translate(0,bob);
  g.rotate(a.facing + Math.PI / 2);
  polygon(g,[[-.25,-.24],[-.39,.03],[-.48,.48],[-.16,.40],[.01,.53],[.36,.40],[.30,-.19]],cloth,"#182024");
  polygon(g,[[-.27,-.04],[-.08,.05],[-.24,.37],[-.37,.38]],player?"#689395":adept?"#715c78":"#85765a");
  polygon(g,[[.06,-.15],[.28,-.12],[.25,.34],[.04,.42]],"#26343c");
  g.strokeStyle="#bca675";g.lineWidth=.045;g.beginPath();g.moveTo(-.31,.32);g.lineTo(-.07,.40);g.lineTo(.18,.32);g.stroke();
  const metal=player?"#a1bcb3":adept?"#b3a3b6":"#a58f68";
  disc(g,-.26,-.10,.16,metal,"#394344");disc(g,.25,-.10,.145,cloth,"#484d44");
  g.strokeStyle="#bfaa77";g.lineWidth=.075;g.beginPath();g.moveTo(.33,.15);g.lineTo(.39,-.55);g.stroke();
  glow(g,.39,-.56,.25,accent);disc(g,.39,-.56,.071,accent);
  polygon(g,[[0,-.43],[.19,-.29],[.19,-.10],[.03,.08],[-.19,-.02],[-.22,-.25]],player?"#7d9a99":adept?"#797383":"#aa9976",metal);
  polygon(g,[[-.14,-.27],[.15,-.27],[.12,-.09],[0,-.035],[-.12,-.105]],"#283139");
  g.strokeStyle=accent;g.lineWidth=.035;g.beginPath();g.moveTo(-.10,-.21);g.lineTo(.11,-.21);g.stroke();
  g.restore();
  if(a.ward){g.lineWidth=.075;disc(g,a.x,a.y,.62,"#efc6711c","#edc574d9");}
  if(a.flash>0)glow(g,a.x,a.y,.7,"#fff4d7aa");
  if(a.cast){const c=a.cast.key==="field"||a.cast.key==="star"||a.cast.key==="gates"?"#c19cfa":"#ffe0a0";
    glow(g,a.x+Math.cos(a.facing)*.45,a.y+Math.sin(a.facing)*.45,.53,c);
    g.strokeStyle=c;g.lineWidth=.045;g.setLineDash([.13,.13]);g.beginPath();g.moveTo(a.x,a.y);g.lineTo(a.x+Math.cos(a.facing)*1.65,a.y+Math.sin(a.facing)*1.65);g.stroke();g.setLineDash([]);}
}

export function drawCourt(canvas,s,active,now) {
  const rect=canvas.getBoundingClientRect(),w=Math.max(1,Math.round(rect.width*Math.min(2,devicePixelRatio))),h=Math.max(1,Math.round(rect.height*Math.min(2,devicePixelRatio)));
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const g=canvas.getContext("2d"),world=s.world;g.setTransform(w/world.width,0,0,h/world.height,0,0);g.clearRect(0,0,world.width,world.height);
  for(const a of s.actors){
    const f=a.field;
    if(f) for(let i=0;i<f.eyes.length;i++){
      const eye=f.eyes[i];if(!eye.live)continue;
      const angle=f.offset+i*TAU/f.eyes.length,half=Math.PI/f.eyes.length;
      g.lineWidth=.055;g.beginPath();g.moveTo(f.x,f.y);g.arc(f.x,f.y,f.r,angle-half,angle+half);g.closePath();g.fillStyle="#a982ed22";g.fill();g.strokeStyle="#c4a7e8a6";g.stroke();
      glow(g,eye.x,eye.y,.52,"#c59affbb");polygon(g,[[eye.x,eye.y-.25],[eye.x+.17,eye.y],[eye.x,eye.y+.25],[eye.x-.17,eye.y]],"#e8d3ff","#5b4177");
    }
    if(a.gate)for(const o of [a.gate,a.gate.exit]){g.lineWidth=.085;disc(g,o.x,o.y,.42,"#28253299","#d4b3fc");}
  }
  for(const o of s.stars)if(o.live){
    glow(g,o.x,o.y,.82,"#aa7ee382");g.lineWidth=.065;
    disc(g,o.x,o.y,o.r,"#23142f","#c6a0f2");disc(g,o.x,o.y,o.r*.58,"#584068");disc(g,o.x-.08,o.y-.09,.065,"#f0dfff");
  }
  const figures=[...world.solids.map(o=>({y:o.y,draw:()=>pillar(g,o)})),...s.actors.map(a=>({y:a.y,draw:()=>actor(g,a,now)}))];
  for(const item of figures.sort((a,b)=>a.y-b.y))item.draw();
  for(const o of s.balls){
    g.lineWidth=o.r*.95;g.strokeStyle="#ffca79aa";g.lineCap="round";g.beginPath();o.trail.forEach((p,i)=>i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y));g.lineTo(o.x,o.y);g.stroke();
    glow(g,o.x,o.y,o.r*3.6,"#ffb943d5");disc(g,o.x,o.y,o.r,"#fff2c9","#e8b16c");
  }
  for(const fx of s.effects){
    const progress=1-fx.life/fx.maxLife,r=fx.r*(.2+.8*progress);
    g.save();g.globalAlpha=1-progress;g.lineWidth=fx.type==="blast"?.11:.045;
    if(fx.type==="blast"){glow(g,fx.x,fx.y,r,"#ead1f5e8");disc(g,fx.x,fx.y,r,null,"#e7c391");}
    else disc(g,fx.x,fx.y,r,null,fx.school==="yin"?"#d7b9ff":"#ffe1a2");g.restore();
  }
  if(active){const p=s.actors[0];g.lineWidth=.035;disc(g,p.aim.x,p.aim.y,.18,null,"#f5dea9bb");}
}
