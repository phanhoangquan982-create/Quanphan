const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const rooms=new Map();
const server=http.createServer((q,r)=>{
  if(!['/','/index.html'].includes(q.url.split('?')[0])){r.writeHead(404);return r.end()}
  r.writeHead(200,{'content-type':'text/html; charset=utf-8'});fs.createReadStream(path.join(__dirname,'index.html')).pipe(r);
});
function frame(data,op=1){const n=data.length;return Buffer.concat([Buffer.from(n<126?[128|op,n]:[128|op,126,n>>8,n&255]),data])}
const send=(s,o)=>{if(s&&s.writable)s.write(frame(Buffer.from(JSON.stringify(o))))};
const cast=(room,o)=>room.players.forEach(p=>send(p.sock,o));
const state=room=>cast(room,{t:'state',room:room.code,winner:room.winner,players:[...room.players.values()].map(({id,name,color,hp,hits})=>({id,name,color,hp,hits,dead:hp<=0}))});
function handle(sock,m){
  if(m.t==='join'){
    const code=String(m.room).slice(0,6),id=String(m.id).slice(0,16);
    let room=rooms.get(code);if(!room)rooms.set(code,room={code,players:new Map(),winner:'',shots:new Set()});
    let p=room.players.get(id);
    if(!p){
      if(room.players.size>=4)return send(sock,{t:'error',msg:'Phòng đã đủ 4 người.'});
      const used=[...room.players.values()].map(x=>x.color);
      const color=[m.color,0,1,2,3].find(c=>[0,1,2,3].includes(c)&&!used.includes(c));
      room.players.set(id,p={id,color,hp:100,hits:0,last:0});
    }
    clearTimeout(p.timer);p.name=String(m.name).slice(0,12);p.sock=sock;sock.room=room;sock.pid=id;
    return state(room);
  }
  const room=sock.room,me=room&&room.players.get(sock.pid);if(!me)return;
  if(m.t==='new'){room.winner='';room.shots.clear();room.players.forEach(p=>{p.hp=100;p.hits=0});return state(room)}
  if(m.t!=='hit'||room.shots.has(m.shotId)||Date.now()-me.last<150)return;
  const foe=[...room.players.values()].find(p=>p!==me&&p.color===m.color);
  if(!foe||room.winner||me.hp<=0||foe.hp<=0)return;
  room.shots.add(m.shotId);me.last=Date.now();me.hits++;foe.hp=Math.max(0,foe.hp-20);
  const alive=[...room.players.values()].filter(p=>p.hp>0);
  if(room.players.size>1&&alive.length===1)room.winner=alive[0].id;
  cast(room,{t:'hit',from:me.id,to:foe.id,name:foe.name,hp:foe.hp});state(room);
}
function leave(sock){
  const room=sock.room,p=room&&room.players.get(sock.pid);if(!p||p.sock!==sock)return;
  clearTimeout(p.timer);p.timer=setTimeout(()=>{room.players.delete(p.id);room.players.size?state(room):rooms.delete(room.code)},30000);
}
server.on('upgrade',(req,sock)=>{
  const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();
  const accept=crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  let buf=Buffer.alloc(0);
  sock.on('data',d=>{
    buf=Buffer.concat([buf,d]);if(buf.length>1e5)return sock.destroy();
    while(buf.length>=6){
      const op=buf[0]&15;let len=buf[1]&127,off=2;
      if(len===126){len=buf.readUInt16BE(2);off=4}else if(len===127)return sock.destroy();
      if(buf.length<off+4+len)return;
      const mask=buf.subarray(off,off+4),data=Buffer.from(buf.subarray(off+4,off+4+len));
      for(let i=0;i<len;i++)data[i]^=mask[i%4];
      buf=buf.subarray(off+4+len);
      if(op===8)return sock.end();
      if(op===9)sock.write(frame(data,10));
      if(op===1)try{handle(sock,JSON.parse(data))}catch{}
    }
  });
  sock.on('error',()=>sock.destroy());sock.on('end',()=>sock.end());sock.on('close',()=>leave(sock));
});
server.listen(process.env.PORT||3000,()=>console.log('Gun Quân: http://localhost:'+(process.env.PORT||3000)));
