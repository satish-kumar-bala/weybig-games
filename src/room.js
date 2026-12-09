// Direct two-player connection. The invite and reply carry the session description
// so the static Hostinger build can pair players without a matchmaking server.
export function setupRaceRoom({ dialog, onStart, onProgress, onDisconnect, getMode }) {
  const field = id => dialog.querySelector('#'+id);
  const message = text => { field('roomStatus').textContent = text; };
  let peer, channel, host = false, active = false, timeout;
  function close() {
    clearTimeout(timeout);
    active = false;
    if (channel) channel.onclose = null;
    channel?.close(); peer?.close(); peer = null; channel = null;
  }
  function attach(dc) {
    channel = dc;
    dc.onopen = () => {
      clearTimeout(timeout);
      message('Connected. Waiting for the race to start.');
      if (host) {
        const packet = { type:'start', mode:getMode(), seed:crypto.randomUUID() };
        dc.send(JSON.stringify(packet));
        active=true; dialog.close(); onStart(packet);
      }
    };
    dc.onmessage = ({data}) => {
      let p;
      try { p=JSON.parse(data); } catch {return;}
      if (!p || typeof p !== 'object') return;
      if (!active && !host && p.type==='start' && ['pool','snooker'].includes(p.mode) && typeof p.seed==='string' && p.seed.length<=80) {
        active=true; dialog.close(); onStart(p);
      } else if(active && p.type==='progress' && Number.isInteger(p.pots) && p.pots>=0 && p.pots<=5 && (p.time===null || (Number.isFinite(p.time)&&p.time>=0))) onProgress(p);
    };
    dc.onclose = () => { if(active) onDisconnect(); else message('Connection closed. Create a new invite to retry.'); };
  }
  function create(isHost) {
    close(); host=isHost;
    peer=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    if(host) attach(peer.createDataChannel('pot-rush')); else peer.ondatachannel=e=>attach(e.channel);
    return peer;
  }
  function read(type) {
    const raw=field('incoming').value.trim();
    if(!raw || raw.length>100000) throw Error('Paste the connection code first.');
    const p=JSON.parse(atob(raw));
    if(p.type!==type || typeof p.sdp!=='string') throw Error('Check that you pasted the correct code.');
    return p;
  }
  async function describe(pc, description) {
    await pc.setLocalDescription(description);
    if(pc.iceGatheringState!=='complete') await new Promise(resolve=>{
      const end=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);resolve();};
      const changed=()=>{if(pc.iceGatheringState==='complete')end();};
      const timer=setTimeout(end,4500);pc.addEventListener('icegatheringstatechange',changed);
    });
    if(pc!==peer) return;
    field('outgoing').value=btoa(JSON.stringify(pc.localDescription));
    message(host?'Send your invite to the other player. Paste their reply below and connect.':'Send your reply to the host. Keep this window open.');
  }
  async function act(fn) {
    try {await fn();} catch(e){message('Could not connect. '+e.message);}
  }
  field('createInvite').onclick=()=>act(async()=>{message('Preparing invite…');const pc=create(true);await describe(pc,await pc.createOffer());});
  field('joinInvite').onclick=()=>act(async()=>{const offer=read('offer');message('Preparing reply…');const pc=create(false);await pc.setRemoteDescription(offer);await describe(pc,await pc.createAnswer());});
  field('connectReply').onclick=()=>act(async()=>{if(!host||!peer)throw Error('Create an invite first.');await peer.setRemoteDescription(read('answer'));message('Connecting…');clearTimeout(timeout);timeout=setTimeout(()=>message('Connection timed out. Try the same Wi-Fi or create a fresh invite.'),18000);});
  field('copyCode').onclick=()=>act(async()=>{const out=field('outgoing');if(!out.value)return;out.select();await navigator.clipboard.writeText(out.value);message('Code copied.');});
  field('cancelRoom').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(!active)close();});
  return {open(){close();field('incoming').value='';field('outgoing').value='';message('One player creates an invite. The other pastes it and creates a reply.');dialog.showModal();},
    report(pots,time=null){if(channel?.readyState==='open')channel.send(JSON.stringify({type:'progress',pots:Math.min(5,pots),time}));},close};
}
