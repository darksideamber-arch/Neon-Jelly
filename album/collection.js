// A run can end or restart without clearing the album. Only the parent game stores game progress.
const JellyCollection = (() => {
  const all = Array.from({length:20},(_,i)=>String(i+1).padStart(2,'0'));
  function open(key) {
    let ids=[], persistent=true;
    try {
      let raw = JSON.parse(localStorage.getItem(key) || 'null');
      if(raw===null){
        const prev=JSON.parse(localStorage.getItem('neon-jelly-story-album-v2')||'[]');
        if(Array.isArray(prev)&&prev.length){
          const remap={'02':'18','18':'19','19':'20'};
          const valid=all.slice(0,19).filter(id=>prev.includes(id));
          ids=valid.length===19?all.slice():valid.map(id=>remap[id]||id).sort();
          save();
        }
      }
      if (Array.isArray(raw)) ids = all.filter(id=>raw.includes(id));
    } catch { persistent=false }
    function save() {
      try { localStorage.setItem(key, JSON.stringify(ids)); persistent=true }
      catch { persistent=false }
    }
    function sync(){
      try {
        const saved=JSON.parse(localStorage.getItem(key)||'[]');
        if(Array.isArray(saved))ids=all.filter(id=>ids.includes(id)||saved.includes(id));
      } catch { persistent=false }
    }
    return {
      sync,
      get ids(){return ids.slice()},
      get persistent(){return persistent},
      clear(level, random=Math.random) {
        if (![3,6,9].includes(level)) return [];
        sync();
        const pool=all.filter(id=>!ids.includes(id)&&(level===9||id!=='20'));
        const picks=[];
        if(level===9) picks.push(...pool);
        else {
          const count = random()<.5 ? 1 : 2;
          while (pool.length && picks.length<count) picks.push(pool.splice(Math.floor(random()*pool.length),1)[0]);
        }
        ids=ids.concat(picks).sort();
        save();
        return picks;
      },

    }
  }
  return {all,open};
})();
