import * as THREE from 'three';
const Q=new URLSearchParams(location.search),calm=matchMedia('(prefers-reduced-motion:reduce)').matches,$=i=>document.getElementById(i);
const C={turf:'#2456bf',line:'#f5f7f2',ball:'#d6f24b',glass:'#a9d3d8',frame:'#1b2a3a',dusk:'#f0a07f'};
const V=(x,y,z)=>new THREE.Vector3(x,y,z),G=9.81;
/* An invented point, in metres and seconds. Origin under the net, z grows towards the stand. */
const PATH=[[0,-2.6,1,7.4,0],[.95,1.8,.033,-5.4],[1.35,2.7,.95,-7.5,2],[2.25,1.7,1.55,2.4,1],[2.85,-2.2,.033,-6.6],[3.1,-2.9,.9,-9.93],[3.65,-2.6,.8,-8.3,3],[5.35,.9,2.72,3.4,1],[5.75,2.9,.033,-4.2],[6.4,4.3,4.4,-10.8]];
const END=7.4,HITS=PATH.filter(p=>p.length===5).map(([t,x,y,z,who])=>({t,who,p:V(x,y,z)}));
const MOVES=[[[0,-2.3,7.6],[1.2,-2.4,4],[2.4,-2.3,2.9],[7.4,-2.4,3]],[[0,2.1,6.6],[1.3,1.6,3.6],[2.25,1.35,2.85],[3.9,1.7,2.6],[5.3,.62,3.85],[7.4,1,3.2]],[[0,2.4,-6.4],[1.3,2.4,-7.9],[3,2,-7],[5.6,2.3,-7.2],[6.3,3.3,-8.4],[7.4,3.4,-8.6]],[[0,-2.4,-6.6],[2.2,-2.2,-7.2],[3.6,-2.3,-8.75],[5.3,-2.3,-7.4],[7.4,-1.6,-7.6]]];
const smooth=k=>k*k*(3-2*k);
function ballAt(t,o=V()){t=Math.max(0,Math.min(6.4,t));let i=0;while(i<PATH.length-2&&t>PATH[i+1][0])i++;const a=PATH[i],b=PATH[i+1],T=b[0]-a[0],s=t-a[0],k=s/T;return o.set(a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2]+G/2*T*T)/T*s-G/2*s*s,a[3]+(b[3]-a[3])*k)}
function feet(i,t){const m=MOVES[i];let j=0;while(j<m.length-2&&t>m[j+1][0])j++;const a=m[j],b=m[j+1],k=smooth(Math.max(0,Math.min(1,(t-a[0])/(b[0]-a[0]))));return V(a[1]+(b[1]-a[1])*k,0,a[2]+(b[2]-a[2])*k)}

const R=new THREE.WebGLRenderer({canvas:$('c'),antialias:true,preserveDrawingBuffer:Q.has('still')});R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;R.toneMapping=THREE.NoToneMapping;
const scene=new THREE.Scene();scene.background=new THREE.Color(C.dusk);scene.fog=new THREE.Fog(C.dusk,34,95);
const cam=new THREE.PerspectiveCamera(40,1,.06,220);
scene.add(new THREE.HemisphereLight('#ffe9dc','#6f86c9',2.1));const sun=new THREE.DirectionalLight('#ffd9b8',2.7);sun.position.set(-17,9.5,7);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-15,right:15,top:15,bottom:-15,near:1,far:50});sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;scene.add(sun);
const mat=(c,o={})=>new THREE.MeshLambertMaterial({color:c,...o}),flat=(c,o={})=>new THREE.MeshBasicMaterial({color:c,...o});
const add=(g,m,x,y,z,s)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);if(s?.includes('c'))o.castShadow=true;if(s?.includes('r'))o.receiveShadow=true;scene.add(o);return o};
/* ground and court: official sizes, 20 by 10 m, service lines at 6.95 m */
const ground=add(new THREE.PlaneGeometry(400,400),mat('#e08c6c'),0,-.03,0,'r');ground.rotation.x=-Math.PI/2;
add(new THREE.BoxGeometry(10.5,.06,20.5),mat(C.frame),0,-.032,0,'r');const turf=add(new THREE.PlaneGeometry(10,20),mat(C.turf),0,.002,0,'r');turf.rotation.x=-Math.PI/2;
const paint=(w,h,x,z)=>{const p=add(new THREE.PlaneGeometry(w,h),mat(C.line),x,.008,z,'r');p.rotation.x=-Math.PI/2};paint(10,.05,0,6.95);paint(10,.05,0,-6.95);paint(.05,14.3,0,0);
/* the title is painted on the turf, where courts carry their lettering */
const tc=document.createElement('canvas');tc.width=2048;tc.height=512;const tx=new THREE.CanvasTexture(tc);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=R.capabilities.getMaxAnisotropy();
const title=add(new THREE.PlaneGeometry(9.5,2.375),mat('#ffffff',{map:tx,transparent:true}),0,.01,8.45,'r');title.rotation.x=-Math.PI/2;
function letter(s){const g=tc.getContext('2d');g.clearRect(0,0,2048,512);g.fillStyle=C.line;g.textAlign='center';g.textBaseline='alphabetic';let f=400;g.fontStretch='semi-condensed';do{f-=4;g.font=`800 ${f}px Saira`}while(g.measureText(s).width>1990);g.fillText(s,1024,256+f*.36);tx.needsUpdate=true}
/* cage */
const post=(x,z,h)=>add(new THREE.BoxGeometry(.09,h,.09),mat(C.frame),x,h/2,z,'c'),bar=(x,y,z,w,d)=>add(new THREE.BoxGeometry(w,.06,d),mat(C.frame),x,y,z,'c');
const gl=flat(C.glass,{transparent:true,opacity:.2,side:THREE.DoubleSide,depthWrite:false,fog:false});
const mc=document.createElement('canvas');mc.width=mc.height=64;{const g=mc.getContext('2d');g.strokeStyle=C.frame;g.lineWidth=5;g.strokeRect(0,0,64,64)}const mt=new THREE.CanvasTexture(mc);mt.wrapS=mt.wrapT=THREE.RepeatWrapping;mt.anisotropy=8;
function wall(w,h,x,y,z,ry,mesh){let m=gl;if(mesh){const t=mt.clone();t.needsUpdate=true;t.repeat.set(w/.2,h/.2);m=flat('#ffffff',{map:t,transparent:true,opacity:.62,side:THREE.DoubleSide,depthWrite:false})}const o=add(new THREE.PlaneGeometry(w,h),m,x,y,z);o.rotation.y=ry;return o}
const near=new THREE.Group();scene.add(near);
for(const s of [-1,1]){const z=s*10,back=[wall(10,3,0,1.5,z,0),wall(10,1,0,3.5,z,0,true),bar(0,3,z,10,.06),bar(0,4,z,10,.06),...[-5,-3,-1,1,3,5].map(x=>post(x,z,4))];if(s>0)near.add(...back);
 for(const e of [-1,1]){const x=e*5;wall(2,3,x,1.5,s*9,Math.PI/2);wall(2,2,x,1,s*7,Math.PI/2);wall(2,1,x,3.5,s*9,Math.PI/2,true);wall(2,1,x,2.5,s*7,Math.PI/2,true);wall(4.7,3,x,1.5,s*3.65,Math.PI/2,true);bar(x,3,s*9,.06,2);bar(x,2,s*7,.06,2);bar(x,3,s*3.65,.06,4.7);bar(x,3,s*7,.06,2);bar(x,4,s*9,.06,2);for(const q of [8,6,3.6,1.3])post(x,s*q,q===8?4:3);
  if(s>0)continue;const lx=e*5.5,lz=-8.4;add(new THREE.CylinderGeometry(.06,.08,6.4,10),mat(C.frame),lx,3.2,lz,'c');add(new THREE.BoxGeometry(.95,.12,.42),mat(C.frame),lx-e*.35,6.4,lz,'c');add(new THREE.PlaneGeometry(.85,.34),flat('#fff6df'),lx-e*.35,6.33,lz).rotation.x=Math.PI/2}}
/* net: 0.88 m in the middle, 0.92 m at the posts */
{const n=40,g=new THREE.PlaneGeometry(10,.9,n,1),p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),top=.88+.04*(x/5)**2;p.setY(i,p.getY(i)>0?top:.02)}const t=mt.clone();t.needsUpdate=true;t.repeat.set(125,11);add(g,flat('#ffffff',{map:t,transparent:true,opacity:.85,side:THREE.DoubleSide,depthWrite:false}),0,0,0);
 const c=new THREE.CatmullRomCurve3([...Array(9)].map((_,i)=>{const x=-5+i*1.25;return V(x,.88+.04*(x/5)**2,0)}));add(new THREE.TubeGeometry(c,40,.035,8),mat(C.line),0,0,0,'c')}
/* skyline, only shapes against the light */
{const m=flat('#d9805f',{fog:true}),r=(n=>()=>(n=(n*16807)%2147483647)/2147483647)(77);for(let i=0;i<46;i++){const a=-Math.PI+i/46*Math.PI*2,d=62+r()*12,h=3+r()*r()*17,w=4+r()*7;const b=add(new THREE.BoxGeometry(w,h,w),m,Math.sin(a)*d,h/2,Math.cos(a)*d);b.rotation.y=a}
 const s=add(new THREE.CircleGeometry(7.5,64),flat('#ffd2a8',{fog:false}),-34,13,-92);s.lookAt(0,4,0)}

/* players: mannequins driven by joints, as a tracker would give them */
const cyl=new THREE.CylinderGeometry(1,1,1,14),ball=new THREE.SphereGeometry(1,32,22),up=V(0,1,0);
class Player{constructor(i){this.i=i;const a=i<2;this.g=new THREE.Group();scene.add(this.g);const M={s:mat(a?C.line:C.frame),k:mat('#c98663'),d:mat(a?C.frame:C.line),h:mat('#2a1c1a'),r:mat(a?C.dusk:C.glass),e:mat(C.frame)};this.L={};this.S={};this.M=M;
  const L=(n,r,m,r2)=>{const o=new THREE.Mesh(r2?new THREE.CylinderGeometry(r2/r,1,1,14):cyl,M[m]);o.userData.r=r;o.castShadow=true;this.g.add(o);this.L[n]=o},S=(n,r,m)=>{const o=new THREE.Mesh(ball,M[m]);o.scale.setScalar(r);o.castShadow=true;this.g.add(o);this.S[n]=o};
  L('torso',.135,'s',.185);L('neck',.055,'k');for(const e of ['l','r']){L('ua'+e,.062,'s');L('fa'+e,.043,'k');L('th'+e,.09,'d');L('sh'+e,.055,'k');S('sho'+e,.092,'s');S('elb'+e,.056,'k');S('han'+e,.055,'k');S('kne'+e,.068,'k');S('hip'+e,.115,'d');S('foo'+e,.08,'s')}S('head',.118,'k');S('hair',.122,'h');S('chest',.16,'s');
  this.rk=new THREE.Group();const head=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.038,28),M.r);head.scale.z=1.14;head.rotation.x=Math.PI/2;head.position.y=.32;const rim=new THREE.Mesh(new THREE.TorusGeometry(.132,.02,8,30),M.e);rim.scale.y=1.14;rim.position.y=.32;const hd=new THREE.Mesh(new THREE.CylinderGeometry(.017,.017,.2,8),M.e);hd.position.y=.08;this.rk.add(head,rim,hd);
  for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)if(x*x+y*y<6){const h=new THREE.Mesh(new THREE.CylinderGeometry(.0075,.0075,.041,8),M.e);h.rotation.x=Math.PI/2;h.position.set(x*.036,.32+y*.04,0);this.rk.add(h)}this.rk.traverse(o=>o.castShadow=true);this.g.add(this.rk);this.face=i<2?Math.PI:0;this.eye=V();this.walk=i*1.7}
 limb(n,a,b){const o=this.L[n],d=b.clone().sub(a),l=d.length();o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(up,d.normalize());o.scale.set(o.userData.r,l,o.userData.r)}
 pose(t){const p=feet(this.i,t),q=feet(this.i,Math.min(END,t+.05)),v=q.clone().sub(p).multiplyScalar(20),sp=v.length(),b=ballAt(t),want=Math.atan2(b.x-p.x,b.z-p.z);this.face=want;const F=V(Math.sin(want),0,Math.cos(want)),Rt=V(-F.z,0,F.x),w=t*9.5+this.walk,st=Math.min(1,sp/2.6);
  const P=(x,y,f)=>p.clone().addScaledVector(Rt,x).addScaledVector(F,f).setY(y);let h=null,sw=0;for(const k of HITS)if(k.who===this.i&&Math.abs(t-k.t)<.62){h=k;const d=t-k.t;sw=d<0?smooth(1+d/.62):1-smooth(d/.62);this.d=d}
  const high=h&&h.p.y>2,crouch=(high?0:.1)-(high?sw*.09:0),hy=.93-crouch+Math.abs(Math.sin(w))*.03*st,sy=hy+.5,lean=.13*(high?-.6:1),hc=P(0,hy,0),cc=P(0,sy,lean);
  const hd=P(0,sy+.27,lean+.05);this.S.head.position.copy(hd);this.S.head.scale.set(.105,.13,.115);this.S.hair.position.copy(hd).add(V(0,.035,0)).addScaledVector(F,-.022);this.S.chest.position.copy(P(0,sy-.03,lean));this.S.chest.scale.set(.19,.12,.13);this.S.chest.rotation.y=want;this.eye.copy(hd).addScaledVector(F,.11).add(V(0,.03,0));
  this.limb('torso',hc,cc);this.L.torso.scale.x=.17;this.limb('neck',cc,hd);
  for(const [e,s] of [['l',-1],['r',1]]){const ph=w+(s>0?Math.PI:0),vd=sp>.1?v.clone().normalize():F,step=Math.sin(ph)*.34*st,lift=Math.max(0,Math.cos(ph))*.17*st,ft=P(s*.2,.06+lift+(high?sw*.1:0),0).addScaledVector(vd,step),hp=P(s*.105,hy-.02,0),kn=hp.clone().lerp(ft,.5).addScaledVector(F,.13+crouch*.7);this.S['hip'+e].position.copy(hp);this.S['kne'+e].position.copy(kn);this.S['foo'+e].position.copy(ft).addScaledVector(F,.05);this.S['foo'+e].scale.set(.055,.05,.12);this.S['foo'+e].rotation.y=want;this.limb('th'+e,hp,kn);this.limb('sh'+e,kn,ft);
   const sh=P(s*.215,sy-.01,lean);let ha=s>0?P(.12,sy-.33,lean+.42):P(-.05,sy-.3,lean+.44);if(h){if(s>0){const hit=h.p.clone().add(sh.clone().sub(h.p).normalize().multiplyScalar(.36)),back=P(.55,high?sy+.2:sy-.12,-.32),fol=P(-.2,sy-.02,lean+.52);ha=this.d<0?ha.clone().lerp(back,smooth(Math.min(1,sw*1.6))).lerp(hit,smooth(Math.max(0,(this.d+.17)/.17))):hit.clone().lerp(fol,smooth(Math.min(1,this.d/.3))).lerp(ha,smooth(Math.max(0,(this.d-.3)/.32)))}else if(high)ha=ha.lerp(P(-.18,sy+.62,lean+.32),this.d<0?sw:sw*.5);else ha=ha.lerp(P(-.5,sy-.18,lean+.2),sw)}
   const D=ha.clone().sub(sh),max=.585;if(D.length()>max)ha=sh.clone().add(D.setLength(max));const el=sh.clone().lerp(ha,.5),bend=Math.sqrt(Math.max(0,.0874-sh.distanceToSquared(ha)/4));el.add(V(0,-bend*.8,0)).addScaledVector(Rt,s*bend*.6);this.S['sho'+e].position.copy(sh);this.S['elb'+e].position.copy(el);this.S['han'+e].position.copy(ha);this.limb('ua'+e,sh,el);this.limb('fa'+e,el,ha);if(s>0){const dir=h&&Math.abs(this.d)<.17?h.p.clone().sub(ha).normalize():ha.clone().sub(el).normalize().add(V(0,.75,0)).normalize();this.rk.position.copy(ha);const z=F.clone().sub(dir.clone().multiplyScalar(F.dot(dir))).normalize(),x=dir.clone().cross(z);this.rk.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,dir,z))}}
  this.p=p}
 first(on){for(const n of ['head','hair','chest'])this.S[n].visible=!on;for(const n of ['torso','neck'])this.L[n].visible=!on;for(const e of ['shol','shor'])this.S[e].visible=!on}}
const PL=[0,1,2,3].map(i=>new Player(i));
const B=add(ball,flat(C.ball),0,0,0,'c');B.scale.setScalar(.0335*1.9);
const TN=26,tg=new THREE.BufferGeometry(),tp=new Float32Array(TN*6),ti=[];for(let i=0;i<TN-1;i++)ti.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);tg.setAttribute('position',new THREE.BufferAttribute(tp,3));tg.setIndex(ti);const trail=new THREE.Mesh(tg,flat(C.ball,{side:THREE.DoubleSide,fog:false}));trail.frustumCulled=false;scene.add(trail);

let W,H,view=Q.has('p')?+Q.get('p'):-1,time=Q.has('t')?+Q.get('t'):1.5,speed=1,fly=view>=0?1:0,from=null,flyT=0,L=Q.get('l')||'es';const still=Q.has('still');
const seat=()=>{const tall=H>W*1.05;return{p:tall?V(0,17.5,23.5):V(0,10.4,21.4),l:tall?V(0,-.5,-2.2):V(0,-.3,.55),f:tall?53:35}};
const look=V(),cl=V(),ey=V();
function camera(dt){const s=seat();let e=null;if(view>=0){const pl=PL[view];ey.lerp(pl.eye,ey.lengthSq()?Math.min(1,dt*22):1);const b=ballAt(time),far=Math.max(1.2,Math.hypot(b.x-ey.x,b.z-ey.z)),rise=Math.max(-.42,Math.min(.27,(b.y-ey.y)/far));/* the head never tilts so far that the court is lost */b.y=ey.y+rise*far;if(b.distanceTo(ey)<2.2)b.sub(ey).setLength(2.2).add(ey);look.lerp(b,look.lengthSq()?Math.min(1,dt*9):1);e={p:ey,l:look,f:H>W?92:80}}
 const a=from||s,z=view>=0?e:s,k=from?smooth(Math.min(1,flyT)):1,P=a.p.clone().lerp(z.p,k);if(from)P.y+=Math.sin(k*Math.PI)*1.6;cl.copy(a.l).lerp(z.l,Math.min(1,k*1.15));near.scale.y=Math.max(.001,view>=0?(from?smooth(Math.min(1,flyT*1.5)):1):(from?1-smooth(Math.min(1,flyT*1.3)):0));near.visible=near.scale.y>.01;cam.position.copy(P);cam.fov=a.f+(z.f-a.f)*k;cam.lookAt(cl);cam.updateProjectionMatrix();if(from&&flyT>=1)from=null}
export function go(i){if(i===view)return;from={p:cam.position.clone(),l:cl.clone(),f:cam.fov};flyT=calm?1:0;view=i;if(i>=0){ey.set(0,0,0);look.set(0,0,0)}ui()}
const T={es:{h:'Miralo con sus ojos',p:'Un video de pádel filmado desde la tribuna se convierte en una cancha 3D. Tocá a un jugador y viví el punto desde su lugar.',back:'Volver a la tribuna',slow:'Cámara lenta',play:'Velocidad real',n:i=>`Jugador ${i+1}`,net:d=>`a ${d} m de la red`,eyes:i=>`Los ojos del jugador ${i+1}`,ball:v=>`La pelota viene a ${v} km/h`,away:v=>`La pelota va a ${v} km/h`,ex:'Punto de ejemplo con posiciones inventadas.'},
 en:{h:'See it through their eyes',p:'A padel video filmed from the stands becomes a 3D court. Tap a player and live the point from where they stand.',back:'Back to the stands',slow:'Slow motion',play:'Real speed',n:i=>`Player ${i+1}`,net:d=>`${d} m from the net`,eyes:i=>`Through player ${i+1}’s eyes`,ball:v=>`The ball is coming at ${v} km/h`,away:v=>`The ball is leaving at ${v} km/h`,ex:'Sample point with invented positions.'}};
const tags=PL.map((_,i)=>{const b=document.createElement('button');b.className='tag';b.innerHTML='<i></i><span></span>';b.onclick=()=>go(i);$('tags').append(b);return b});
function ui(){const t=T[L];document.documentElement.lang=L;document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t[e.dataset.t]);document.querySelectorAll('[data-l]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.l===L));document.body.classList.toggle('pov',view>=0);$('who').textContent=view>=0?t.eyes(view):'';$('slow').textContent=speed===1?t.slow:t.play;$('tags').inert=view>=0;letter(t.h)}
function boxes(){const f=(n,d=1)=>n.toLocaleString(L==='es'?'es-AR':'en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),v=V();PL.forEach((p,i)=>{let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const o of [p.S.hair,p.S.fool,p.S.foor,p.S.hanl,p.S.hanr,p.S.shol,p.S.shor]){v.copy(o.position).project(cam);const x=(v.x+1)*W/2,y=(1-v.y)*H/2;a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)}const m=Math.max(5,(d-b)*.09);tags[i].style.cssText=`transform:translate(${a-m}px,${b-m*1.6}px);width:${c-a+m*2}px;height:${d-b+m*2.6}px`;tags[i].lastChild.innerHTML=`<b>${T[L].n(i)}</b> ${T[L].net(f(Math.abs(p.p.z)))}`;tags[i].classList.toggle('low',i>1)})
 if(view>=0){const a=ballAt(time),b2=ballAt(time+.02),kmh=a.distanceTo(b2)/.02*3.6,e=PL[view].eye,near=b2.distanceTo(e)<a.distanceTo(e);$('fact').textContent=time>6.35?'':(near?T[L].ball:T[L].away)(f(kmh,0))}}
const v1=V(),v2=V(),v3=V();
function draw(dt){PL.forEach((p,i)=>{p.pose(Math.min(time,END-.01));p.first(i===view&&(!from||flyT>.86))});ballAt(time,B.position);B.visible=time<6.4;
 for(let i=0;i<TN;i++){ballAt(Math.max(0,time-i*.011),v1);ballAt(Math.max(0,time-i*.011-.01),v2);v3.copy(v1).sub(v2);const s=v3.cross(v2.copy(cam.position).sub(v1)).normalize().multiplyScalar(.055*Math.min(1,v1.distanceTo(cam.position)/5.5)*(1-i/TN)*s0(v3));tp.set([v1.x+s.x,v1.y+s.y,v1.z+s.z,v1.x-s.x,v1.y-s.y,v1.z-s.z],i*6)}tg.attributes.position.needsUpdate=true;trail.visible=B.visible;
 camera(dt);R.render(scene,cam);boxes()}
const s0=v=>Number.isFinite(v.x)?1:0;
function size(){W=innerWidth;H=innerHeight;R.setPixelRatio(Math.min(devicePixelRatio||1,1.75));R.setSize(W,H,false);cam.aspect=W/H;cam.updateProjectionMatrix()}
let last=0;function frame(now){const dt=Math.min(.05,(now-last)/1000);last=now;if(from){flyT+=dt/1.7}/* time stands still while you travel */
 if(!still&&!from){time+=dt*speed;if(time>END)time=0}draw(dt);window.READY=1;requestAnimationFrame(frame)}
$('back').onclick=()=>go(-1);$('slow').onclick=()=>{speed=speed===1?.25:1;ui()};document.querySelectorAll('[data-l]').forEach(b=>b.onclick=()=>{L=b.dataset.l;ui()});addEventListener('keydown',e=>{if(e.key==='Escape')go(-1)});addEventListener('resize',size);
size();Promise.all([document.fonts.load('800 80px Saira'),document.fonts.ready]).finally(()=>{ui();requestAnimationFrame(t=>{last=t;frame(t)})});
