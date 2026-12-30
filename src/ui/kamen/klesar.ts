/** Klesar: vsako ploščo, gumb in napis vmesnika izkleše iz prave teksture kamna. Vse nariše en skriti WebGL, rezultat gre v običajen canvas. */
import kamen from './assets/kamen.webp';
import marmor from './assets/marmor.webp';

export type Look = 'slab' | 'btn' | 'on' | 'pri' | 'gold';
export interface Pit {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}
export interface Job {
  w: number;
  h: number;
  look: Look;
  r: number;
  seed: number;
  dpr: number;
  pits: Pit[];
  /** belo na črnem: kar je treba vklesati */
  carve?: (c: CanvasRenderingContext2D) => void;
}
/** toliko točk sega plošča čez rob elementa, da so okrušeni robovi celi */
export const PAD = 3;

const VS = '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `#version 300 es
precision highp float;
uniform vec2 sz;uniform float S,rad,bev,chip,seed,disp,con,spc,glo,rim,til;uniform int ink;uniform bool gold,has;
uniform vec3 col;uniform vec4 pit[6];uniform float pr[6];uniform int pits;
uniform sampler2D tA,tH,tM;out vec4 o;
float h1(vec2 p){p=fract(p*vec2(.1031,.1030)+seed*.0137);p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13+p.y*3.7);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y)*2.-1.;}
float fb(vec2 p){return (vn(p)+.5*vn(p*2.03+7.)+.25*vn(p*4.1+3.))*1.15;}
float rr(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return -(length(max(q,0.))+min(max(q.x,q.y),0.)-r);}
float sd(vec2 p){float r=min(rad*S,min(sz.x,sz.y)*.5-${PAD}.*S);float d=rr(p-sz*.5,sz*.5-${PAD}.*S,r);
 float n=fb(p/(26.*S)),m=fb(p/(7.*S)+9.);d+=(n*.55+m*.45-.35)*chip*S*.62-chip*S*.1;if(chip>1.)d-=max(0.,fb(p/(15.*S)+41.)-.92)*chip*S*3.;return d;}
float M(vec2 p,float l){return has?textureLod(tM,p/sz,l).r:0.;}
float hh(vec2 p){float t=(texture(tH,p/(til*S)+fract(seed*vec2(.37,.61))).r-.5)*7.;
 if(gold){float k=log2(S);return (M(p,k)*.8+M(p,k+1.4)*1.1+M(p,k+2.4)*1.2)*S*1.9+t*.1*S;}
 float d=sd(p),u=clamp(d/(bev*S),0.,1.),h=(1.-pow(1.-u,2.3))*bev*S*.62+t*disp*S*.55;
 for(int i=0;i<pits;i++){float q=rr(p-pit[i].xy-pit[i].zw*.5,pit[i].zw*.5,pr[i]);h-=smoothstep(0.,2.4*S,q)*3.*S;}
 if(has){float k=log2(S);h-=(M(p,k-.6)*.9+M(p,k+.5)*.9)*S*1.5;}return h;}
void main(){vec2 p=vec2(gl_FragCoord.x,sz.y-gl_FragCoord.y);
 float d=gold?0.:sd(p),al=gold?M(p,0.):clamp(d+.5,0.,1.);if(al<=0.){o=vec4(0);return;}
 float e=.8;float gx=(hh(p+vec2(e,0))-hh(p-vec2(e,0)))/(2.*e),gy=(hh(p+vec2(0,e))-hh(p-vec2(0,e)))/(2.*e);
 vec3 N=normalize(vec3(-gx,-gy,1.)),L=normalize(vec3(-.42,-.62,.66)),H=normalize(L+vec3(0,0,1)),L2=normalize(vec3(.7,.45,.55));
 vec3 a=pow(texture(tA,p/(til*S)+fract(seed*vec2(.37,.61))).rgb,vec3(2.2))/.22;a=max(vec3(0),1.+(a-1.)*con);
 vec3 c=a*col,em=vec3(0);float sp=spc,gl=glo,m2=fb(p/(7.*S)+9.);
 if(rim>0.){float q=(d-bev*S*.55)/(bev*S*.34),k=exp(-q*q)*clamp(.75+m2*.4,0.,1.3);c*=1.+rim*k;sp+=.35*k*min(1.,rim);}
 for(int i=0;i<pits;i++){float q=rr(p-pit[i].xy-pit[i].zw*.5,pit[i].zw*.5,pr[i]);c*=1.-.5*smoothstep(0.,2.4*S,q);}
 vec3 G=vec3(1.,.558,.107);
 if(gold){c=vec3(.8,.381,.042)*(1.+m2*.12);sp=.95;gl=24.;}
 else if(has){float k=clamp(M(p,.3)*1.1,0.,1.);
  if(ink==1){c=mix(c,G*clamp(1.+vn(p/(5.*S))*.16,0.,2.),k);sp=mix(sp,.95,k);gl=mix(gl,26.,k);}
  else if(ink==2){float q=log2(S);em+=vec3(1.,.445,.048)*(k*1.35+(M(p,q+2.)+M(p,q+3.2))*.2);c*=1.-.7*k;}
  else{c=mix(c,vec3(.009,.004,.002),k);sp*=1.-k;}
  c*=1.-.35*(1.-k)*M(p,log2(S)+1.);}
 vec3 x=c*(max(dot(N,L),0.)*1.62*vec3(1.05,.98,.88)+max(dot(N,L2),0.)*.28*vec3(.55,.9,1.)+.24)+pow(max(dot(N,H),0.),gl)*sp*vec3(1.1,.98,.82)+em;
 x=mix(x,.8+.2*tanh((x-.8)/.35),step(.8,x));o=vec4(pow(clamp(x,0.,1.),vec3(.4545)),1.)*al;}`;

const lin = (h: string): [number, number, number] => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
interface Stuff {
  tex: 0 | 1;
  col: [number, number, number];
  bev: number;
  chip: number;
  disp: number;
  con: number;
  spc: number;
  glo: number;
  rim: number;
  til: number;
  ink: number;
}
const DARK: Stuff = { tex: 0, col: lin('#3a3531'), bev: 7, chip: 1.9, disp: 0.42, con: 0.65, spc: 0.24, glo: 18, rim: 1.5, til: 300, ink: 1 };
const LOOK: Record<Look, Stuff> = {
  slab: { ...DARK, col: lin('#2f2b28'), bev: 8, chip: 2.2, disp: 0.3, con: 0.45, spc: 0.18, glo: 16, til: 320 },
  btn: DARK,
  on: { ...DARK, ink: 2 },
  pri: { tex: 1, col: lin('#b89f74'), bev: 9, chip: 2.2, disp: 0.5, con: 0.6, spc: 0.12, glo: 14, rim: 0.35, til: 310, ink: 3 },
  gold: { ...DARK, tex: 0, disp: 0.1, rim: 0, chip: 0 },
};

let gl: WebGL2RenderingContext | null = null;
let glc: HTMLCanvasElement | null = null;
let prog: WebGLProgram;
let loc: Record<string, WebGLUniformLocation | null> = {};
let tex: { a: WebGLTexture; h: WebGLTexture }[] = [];
let mask: WebGLTexture;
let imgs: HTMLImageElement[] = [];
const mc = document.createElement('canvas');
const mx = mc.getContext('2d')!;

function texture(src: TexImageSource, wrap: boolean): WebGLTexture {
  const g = gl!;
  const t = g.createTexture()!;
  g.bindTexture(g.TEXTURE_2D, t);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
  g.generateMipmap(g.TEXTURE_2D);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  for (const w of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, w, wrap ? g.REPEAT : g.CLAMP_TO_EDGE);
  return t;
}
function open(): boolean {
  if (gl) return true;
  glc = document.createElement('canvas');
  gl = glc.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return false;
  const g = gl;
  glc.addEventListener('webglcontextlost', () => (gl = null), { once: true });
  prog = g.createProgram()!;
  for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]] as const) {
    const sh = g.createShader(k)!;
    g.shaderSource(sh, s);
    g.compileShader(sh);
    if (!g.getShaderParameter(sh, g.COMPILE_STATUS) && !g.isContextLost()) console.warn('klesar', g.getShaderInfoLog(sh));
    g.attachShader(prog, sh);
  }
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) {
    gl = null;
    return false;
  }
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const a = g.getAttribLocation(prog, 'a');
  g.enableVertexAttribArray(a);
  g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  loc = {};
  for (const n of ['sz', 'S', 'rad', 'bev', 'chip', 'seed', 'disp', 'con', 'spc', 'glo', 'rim', 'til', 'ink', 'gold', 'has', 'col', 'pit', 'pr', 'pits', 'tA', 'tH', 'tM']) loc[n] = g.getUniformLocation(prog, n);
  tex = imgs.map((im) => {
    const half = document.createElement('canvas');
    const q = (half.width = half.height = im.naturalHeight);
    const x = half.getContext('2d')!;
    x.drawImage(im, 0, 0, q, q, 0, 0, q, q);
    const col = texture(half, true);
    x.drawImage(im, q, 0, q, q, 0, 0, q, q);
    return { a: col, h: texture(half, true) };
  });
  g.uniform1i(loc.tA, 0);
  g.uniform1i(loc.tH, 1);
  g.uniform1i(loc.tM, 2);
  mask = g.createTexture()!;
  return true;
}

/** Nariše ploščo v dani canvas. Vrne false, če telefon tega ne zmore; takrat ostane navaden videz iz CSS. */
export function chisel(out: HTMLCanvasElement, j: Job): boolean {
  if (!open()) return false;
  const g = gl!;
  const S = j.dpr;
  const W = Math.max(2, Math.round((j.w + 2 * PAD) * S));
  const H = Math.max(2, Math.round((j.h + 2 * PAD) * S));
  if (glc!.width < W || glc!.height < H) {
    glc!.width = Math.max(glc!.width, W);
    glc!.height = Math.max(glc!.height, H);
  }
  g.viewport(0, 0, W, H);
  g.clearColor(0, 0, 0, 0);
  g.clear(g.COLOR_BUFFER_BIT);
  const m = LOOK[j.look];
  if (j.carve) {
    mc.width = W;
    mc.height = H;
    mx.fillStyle = '#000';
    mx.fillRect(0, 0, W, H);
    mx.setTransform(S, 0, 0, S, PAD * S, PAD * S);
    mx.fillStyle = mx.strokeStyle = '#fff';
    j.carve(mx);
    mx.setTransform(1, 0, 0, 1, 0, 0);
    g.activeTexture(g.TEXTURE2);
    g.deleteTexture(mask);
    mask = texture(mc, false);
  }
  g.activeTexture(g.TEXTURE0);
  g.bindTexture(g.TEXTURE_2D, tex[m.tex].a);
  g.activeTexture(g.TEXTURE1);
  g.bindTexture(g.TEXTURE_2D, tex[m.tex].h);
  g.activeTexture(g.TEXTURE2);
  g.bindTexture(g.TEXTURE_2D, mask);
  g.uniform2f(loc.sz, W, H);
  for (const [n, v] of Object.entries({ S, rad: j.r, seed: j.seed, bev: m.bev, chip: m.chip, disp: m.disp, con: m.con, spc: m.spc, glo: m.glo, rim: m.rim, til: m.til })) g.uniform1f(loc[n], v);
  g.uniform1i(loc.ink, m.ink);
  g.uniform1i(loc.gold, j.look === 'gold' ? 1 : 0);
  g.uniform1i(loc.has, j.carve ? 1 : 0);
  g.uniform3fv(loc.col, m.col);
  const pits = j.pits.slice(0, 6);
  g.uniform1i(loc.pits, pits.length);
  if (pits.length) {
    g.uniform4fv(loc.pit, pits.flatMap((p) => [(p.x + PAD) * S, (p.y + PAD) * S, p.w * S, p.h * S]));
    g.uniform1fv(loc.pr, pits.map((p) => Math.min(p.r, p.w / 2, p.h / 2) * S));
  }
  g.drawArrays(g.TRIANGLES, 0, 3);
  if (g.isContextLost()) return false;
  if (out.width !== W) out.width = W;
  if (out.height !== H) out.height = H;
  const x = out.getContext('2d')!;
  x.clearRect(0, 0, W, H);
  x.drawImage(glc!, 0, glc!.height - H, W, H, 0, 0, W, H);
  return true;
}

let ready: Promise<boolean> | null = null;
/** Teksturi in pisava morata biti naloženi, preden se kaj izkleše. */
export const klesarReady = (): Promise<boolean> =>
  (ready ??= Promise.all([
    ...[kamen, marmor].map(
      (u) =>
        new Promise<HTMLImageElement>((ok, no) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = no;
          i.src = u;
        })
    ),
  ])
    .then(async (l) => {
      imgs = l;
      await Promise.race([Promise.all([document.fonts.load('900 20px Cinzel', 'AČ'), document.fonts.load('700 16px "Alegreya Sans"', 'AČ')]), new Promise((ok) => setTimeout(ok, 2500))]);
      return open();
    })
    .catch(() => false));
