import { useState, useEffect, useRef, useCallback } from "react";
import {
  sanitizeText, sanitizeTime, sanitizeIcon, sanitizeCat,
  sanitizeNotifText, validateHabits, validateSettings,
  secureGetItem, secureSetItem, rateLimiter,
} from "./security.js";

/* ─── 定数 ──────────────────────────────────────────────── */
const DAYS = ["日","月","火","水","木","金","土"];
const CATS = {
  work:   { label:"仕事・学習",       color:"#007AFF", pastel:"#EBF4FF", dark:"#0062CC" },
  mental: { label:"メンタル",         color:"#AF52DE", pastel:"#F5EEFF", dark:"#8E35C0" },
  health: { label:"健康・運動・睡眠", color:"#34C759", pastel:"#EDFFF2", dark:"#248A3D" },
};
const DEFAULT_HABITS = [
  { id:"h1", name:"英語学習 30分", icon:"📘", cat:"work",   time:"08:00", streak:0, completions:{}, voiceOn:true },
  { id:"h2", name:"瞑想 10分",     icon:"🧘", cat:"mental", time:"07:00", streak:0, completions:{}, voiceOn:true },
  { id:"h3", name:"ウォーキング",  icon:"🏃", cat:"health", time:"07:30", streak:0, completions:{}, voiceOn:true },
  { id:"h4", name:"読書 20分",     icon:"📖", cat:"work",   time:"21:00", streak:0, completions:{}, voiceOn:true },
  { id:"h5", name:"深呼吸エクサ",  icon:"🌬️",cat:"mental", time:"12:00", streak:0, completions:{}, voiceOn:false},
  { id:"h6", name:"22:30就寝",     icon:"😴", cat:"health", time:"22:00", streak:0, completions:{}, voiceOn:false},
];
const QUOTES = [
  "小さな一歩が大きな変化を生む 🌱",
  "今日もチェーンを繋げよう 🔥",
  "継続は力なり。あなたは強い 💪",
  "習慣が未来をつくる ✨",
  "一日一日が積み重なる 🏆",
];
const voiceMsg = {
  remind:   (name)        => `${name}の時間です。今日もチェーンを繋げましょう！`,
  complete: (name,streak) => streak >= 7
    ? `すごい！${name}を達成！${streak}日連続です！この調子で続けましょう！`
    : streak >= 3
    ? `${name}を達成！${streak}日連続！素晴らしいです！`
    : `${name}を達成しました！よくできました！`,
  allDone:  ()            => `今日の習慣をすべて完了しました！完璧な一日です！`,
  preview:  ()            => `音声リマインドのテストです。ちゃんと聞こえますか？`,
};

/* ─── ユーティリティ ─────────────────────────────────────── */
const dateKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const getLast = (n) => Array.from({length:n},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(n-1-i));return d;});
const calcStreak = (completions={}) => {
  let s=0,d=new Date();
  for(let i=0;i<365;i++){if(completions[dateKey(d)])s++;else break;d.setDate(d.getDate()-1);}
  return s;
};
const isQuietHour = (qs,qe) => {
  const now=new Date(),h=now.getHours()*60+now.getMinutes();
  const [sh,sm]=qs.split(":").map(Number),[eh,em]=qe.split(":").map(Number);
  const s=sh*60+sm,e=eh*60+em;
  return s>e?(h>=s||h<e):(h>=s&&h<e);
};

/* ─── ストレージフック ───────────────────────────────────── */
const VALIDATORS = {
  ch_habits3:   validateHabits,
  ch_settings3: validateSettings,
};
const useStorage = (key, init) => {
  const [val, setVal] = useState(() => {
    const parsed = secureGetItem(key, VALIDATORS[key] ?? null);
    return parsed !== null ? parsed : init;
  });
  const save = useCallback((v) => {
    setVal(v);
    secureSetItem(key, v);
  }, [key]);
  return [val, save];
};

/* ─── 音声エンジンフック ─────────────────────────────────── */
const useSpeech = () => {
  const [voices,   setVoices]   = useState([]);
  const [speaking, setSpeaking] = useState(false);
  const synth = typeof window!=="undefined" ? window.speechSynthesis : null;
  useEffect(()=>{
    if(!synth) return;
    const load = ()=>{
      const all = synth.getVoices();
      const jp  = all.filter(v=>v.lang.startsWith("ja"));
      setVoices(jp.length ? jp : all);
    };
    load();
    synth.addEventListener?.("voiceschanged", load);
    return ()=>synth.removeEventListener?.("voiceschanged",load);
  },[synth]);
  const speak = useCallback((text,{volume=1,rate=0.9,pitch=1.1,voiceIdx=0,onEnd}={})=>{
    if(!synth) return;
    synth.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang   = "ja-JP";
    utt.volume = volume;
    utt.rate   = rate;
    utt.pitch  = pitch;
    if(voices[voiceIdx]) utt.voice = voices[voiceIdx];
    utt.onstart = ()=>setSpeaking(true);
    utt.onend   = ()=>{setSpeaking(false);onEnd?.();};
    utt.onerror = ()=>setSpeaking(false);
    synth.speak(utt);
  },[synth,voices]);
  const stop = useCallback(()=>{synth?.cancel();setSpeaking(false);},[synth]);
  return { speak, stop, speaking, voices, supported:!!synth };
};


/* ─── 波形アイコン ───────────────────────────────────────── */
const Waveform = ({color="#6C8EFF",size=22})=>(
  <div style={{display:"flex",alignItems:"center",gap:2,height:size}}>
    {[.35,.65,1,.7,.45,.8,.5].map((h,i)=>(
      <div key={i} style={{width:3,height:size*h,borderRadius:99,background:color,
        animation:`wave ${.6+i*.1}s ease-in-out infinite`,animationDelay:`${i*.07}s`}}/>
    ))}
  </div>
);

/* ─── トグルスイッチ ─────────────────────────────────────── */
const Toggle = ({on,onChange})=>(
  <div onClick={onChange} style={{width:51,height:31,borderRadius:99,cursor:"pointer",flexShrink:0,
    background:on?"#34C759":"#E5E5EA",transition:"background .25s",position:"relative",boxShadow:"inset 0 0 0 1px rgba(0,0,0,.06)"}}>
    <div style={{position:"absolute",top:2,left:on?22:2,width:27,height:27,borderRadius:"50%",
      background:"#fff",boxShadow:"0 2px 6px rgba(0,0,0,.22)",transition:"left .25s cubic-bezier(.34,1.56,.64,1)"}}/>
  </div>
);

/* ─── スライダー ─────────────────────────────────────────── */
const Slider = ({label,value,min,max,step,onChange,color="#6C8EFF",display})=>{
  const pct = ((value-min)/(max-min))*100;
  return(
    <div style={{marginBottom:14}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
        <span style={{fontSize:13,fontWeight:700,color:"#555"}}>{label}</span>
        <span style={{fontSize:13,fontWeight:700,color}}>{display??value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e=>onChange(Number(e.target.value))}
        style={{width:"100%",accentColor:color,
          background:`linear-gradient(to right,${color} 0%,${color} ${pct}%,#EEF1FF ${pct}%,#EEF1FF 100%)`}}/>
    </div>
  );
};

/* ─── メインアプリ ───────────────────────────────────────── */
export default function ChainHabit() {
  const [habits,  setHabits]  = useStorage("ch_habits3",  DEFAULT_HABITS);
  const [settings,setSettings]= useStorage("ch_settings3",{
    quietStart:"22:00",quietEnd:"07:00",notifEnabled:false,
    voiceEnabled:true,voiceVolume:1,voiceRate:0.9,voicePitch:1.1,voiceIdx:0,
  });
  const {speak,stop,speaking,voices,supported:speechOK} = useSpeech();

  const [tab,        setTab]        = useState("home");
  const [celebrating,setCelebrating]= useState(null);
  const [showAdd,    setShowAdd]    = useState(false);
  const [showDetail, setShowDetail] = useState(null);
  const [showNotif,  setShowNotif]  = useState(false);
  const [showVoice,  setShowVoice]  = useState(false);
  const [confetti,   setConfetti]   = useState([]);
  const [addForm,    setAddForm]    = useState({name:"",icon:"⭐",cat:"work",time:"08:00",voiceOn:true});
  const [notifPerm,  setNotifPerm]  = useState(typeof Notification!=="undefined"?Notification.permission:"denied");

  const today  = dateKey();
  const quote  = QUOTES[new Date().getDay()%QUOTES.length];
  const isQuiet= isQuietHour(settings.quietStart,settings.quietEnd);

  /* 音声発声ラッパー（静音・設定チェック込み） */
  const voiceSpeak = useCallback((text)=>{
    if(!settings.voiceEnabled||isQuiet) return;
    // レートリミット: 音声は0.8秒に1回まで（連打防止）
    if(!rateLimiter.canCall("voice")) return;
    const safeText = sanitizeNotifText(text);
    if(!safeText) return;
    speak(safeText,{volume:settings.voiceVolume,rate:settings.voiceRate,pitch:settings.voicePitch,voiceIdx:settings.voiceIdx});
  },[settings,isQuiet,speak]);

  /* 通知 */
  const requestNotif = async()=>{
    if(typeof Notification==="undefined") return;
    const p = await Notification.requestPermission();
    setNotifPerm(p);
    if(p==="granted") setSettings({...settings,notifEnabled:true});
  };
  const sendNotif = useCallback((h)=>{
    if(notifPerm!=="granted"||isQuiet||h.completions?.[today]) return;
    // レートリミット: 同じ習慣への通知は2秒に1回まで
    if(!rateLimiter.canCall("notif_" + h.id)) return;
    const safeTitle = sanitizeNotifText(`${h.icon} ${h.name}`);
    const safeBody  = sanitizeNotifText("今日のチェーンを繋げよう！🔗");
    new Notification(safeTitle, { body: safeBody });
  },[notifPerm,isQuiet,today]);

  /* 完了トグル */
  const toggle = useCallback((id)=>{
    setHabits(prev=>{
      const next = prev.map(h=>{
        if(h.id!==id) return h;
        const comps={...(h.completions||{})};
        const wasDone=!!comps[today];
        comps[today]=!wasDone;
        const streak=calcStreak(comps);
        if(!wasDone){
          setCelebrating(id);
          setConfetti(Array.from({length:12},(_,i)=>({id:Date.now()+i,x:30+Math.random()*40,color:["#6C8EFF","#B48BFF","#52C9A0","#FFB347","#FF6B9D"][i%5]})));
          setTimeout(()=>{setCelebrating(null);setConfetti([]);},900);
          if(h.voiceOn){
            const allDone = prev.every(x=>x.id===id?true:x.completions?.[today]);
            setTimeout(()=>voiceSpeak(allDone&&prev.length>1?voiceMsg.allDone():voiceMsg.complete(h.name,streak+1)),250);
          }
        }
        return {...h,completions:comps,streak};
      });
      return next;
    });
  },[today,setHabits,voiceSpeak]);

  /* 追加・削除 */
  const addHabit = ()=>{
    const safeName = sanitizeText(addForm.name);
    if(!safeName) return;
    // 最大30個まで（異常な数を防ぐ）
    if(habits.length >= 30) return;
    setHabits([...habits,{
      id: "h" + Date.now(),
      name: safeName,
      icon: sanitizeIcon(addForm.icon),
      cat:  sanitizeCat(addForm.cat),
      time: sanitizeTime(addForm.time),
      streak: 0,
      completions: {},
      voiceOn: Boolean(addForm.voiceOn),
    }]);
    setAddForm({name:"",icon:"⭐",cat:"work",time:"08:00",voiceOn:true});
    setShowAdd(false);
  };
  const deleteHabit = (id)=>{setHabits(habits.filter(h=>h.id!==id));setShowDetail(null);};
  const toggleVoice = (id)=>setHabits(habits.map(h=>h.id===id?{...h,voiceOn:!h.voiceOn}:h));

  /* 統計 */
  const last7     = getLast(7);
  const totalDone = habits.filter(h=>h.completions?.[today]).length;
  const totalRate = habits.length?Math.round(totalDone/habits.length*100):0;
  const maxStreak = Math.max(0,...habits.map(h=>h.streak||0));
  const now       = new Date();
  const timeStr   = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;

  return (
    <>
      <div style={{maxWidth:430,margin:"0 auto",minHeight:"100vh",background:"#F2F2F7",position:"relative"}}>

        {/* 紙吹雪 */}
        {confetti.map(c=>(
          <div key={c.id} style={{position:"fixed",left:`${c.x}%`,top:"40%",width:8,height:8,background:c.color,borderRadius:2,zIndex:999,pointerEvents:"none",animation:"confetti .8s ease-out forwards"}}/>
        ))}

        {/* 音声再生バッジ（画面右下に固定） */}
        {speaking && (
          <div className="speaking" style={{
            position:"fixed",bottom:90,right:16,
            background:"rgba(28,28,30,.88)",
            backdropFilter:"blur(12px)",WebkitBackdropFilter:"blur(12px)",
            borderRadius:99,padding:"10px 16px",
            display:"flex",alignItems:"center",gap:10,
            boxShadow:"0 4px 20px rgba(0,0,0,.3)",zIndex:300,
          }}>
            <Waveform color="#fff" size={16}/>
            <span style={{fontSize:13,fontWeight:500,color:"#fff",letterSpacing:-.2}}>読み上げ中</span>
            <button onClick={stop} style={{background:"rgba(255,255,255,.15)",border:"none",borderRadius:99,color:"#fff",fontSize:12,fontWeight:600,cursor:"pointer",padding:"4px 10px"}}>停止</button>
          </div>
        )}

        {/* ══════════════ HOME ══════════════ */}
        {tab==="home" && (
          <div style={{paddingBottom:100}}>
            {/* ヘッダー */}
            <div style={{background:"#F2F2F7",padding:"60px 20px 0"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                <div style={{fontSize:13,color:"#8E8E93",fontWeight:500,letterSpacing:-.1}}>{now.getMonth()+1}月{now.getDate()}日（{DAYS[now.getDay()]}）</div>
                <div style={{display:"flex",gap:6}}>
                  <button onClick={()=>setShowVoice(true)} style={{width:34,height:34,background:"rgba(142,142,147,.12)",border:"none",borderRadius:99,color:"#1C1C1E",fontSize:16,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>🎙️</button>
                  <button onClick={()=>setShowNotif(true)} style={{width:34,height:34,background:"rgba(142,142,147,.12)",border:"none",borderRadius:99,color:"#1C1C1E",fontSize:16,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>🔔</button>
                </div>
              </div>
              <h1 style={{fontSize:34,fontWeight:700,color:"#1C1C1E",letterSpacing:-.5,lineHeight:1.1,marginBottom:20}}>今日の習慣</h1>

              {/* 進捗カード */}
              <div style={{background:"#fff",borderRadius:20,padding:"18px 20px",marginBottom:20,display:"flex",alignItems:"center",gap:18,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                <div style={{position:"relative",width:62,height:62,flexShrink:0}}>
                  <svg width="62" height="62" style={{transform:"rotate(-90deg)"}}>
                    <circle cx="31" cy="31" r="25" fill="none" stroke="#E5E5EA" strokeWidth="5"/>
                    <circle cx="31" cy="31" r="25" fill="none" stroke="#007AFF" strokeWidth="5"
                      strokeDasharray={`${2*Math.PI*25}`} strokeDashoffset={`${2*Math.PI*25*(1-totalRate/100)}`}
                      strokeLinecap="round" style={{transition:"stroke-dashoffset .6s ease"}}/>
                  </svg>
                  <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:13,fontWeight:700,color:"#007AFF"}}>{totalRate}%</div>
                </div>
                <div style={{flex:1}}>
                  <div style={{fontSize:22,fontWeight:700,color:"#1C1C1E",letterSpacing:-.3}}>{totalDone} / {habits.length} 完了</div>
                  <div style={{fontSize:13,color:"#8E8E93",marginTop:3}}>{quote}</div>
                </div>
                {maxStreak>0&&(
                  <div style={{textAlign:"center",flexShrink:0}}>
                    <div style={{fontSize:22,animation:"flame 1s infinite"}}>🔥</div>
                    <div style={{fontSize:12,fontWeight:600,color:"#FF9500",marginTop:2}}>{maxStreak}日</div>
                  </div>
                )}
              </div>
              {(isQuiet||speaking)&&(
                <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap"}}>
                  {isQuiet&&<div style={{display:"flex",alignItems:"center",gap:5,background:"rgba(142,142,147,.12)",borderRadius:99,padding:"6px 12px"}}><span style={{fontSize:13}}>🌙</span><span style={{fontSize:12,color:"#3C3C43",fontWeight:500}}>静音タイム中</span></div>}
                  {speaking&&<div style={{display:"flex",alignItems:"center",gap:5,background:"rgba(0,122,255,.1)",borderRadius:99,padding:"6px 12px"}}><Waveform color="#007AFF" size={13}/><span style={{fontSize:12,color:"#007AFF",fontWeight:500}}>読み上げ中</span></div>}
                </div>
              )}
            </div>

            {/* カード */}
            <div style={{padding:"0 16px"}}>
              {Object.entries(CATS).map(([ck,cat])=>{
                const ch=habits.filter(h=>h.cat===ck);
                if(!ch.length) return null;
                return(
                  <div key={ck} style={{marginBottom:28}} className="fade-in">
                    <div style={{fontSize:13,fontWeight:600,color:"#8E8E93",letterSpacing:-.1,marginBottom:8,paddingLeft:4,textTransform:"uppercase"}}>{cat.label}</div>
                    <div style={{background:"#fff",borderRadius:16,overflow:"hidden",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                    {ch.map((h,idx)=>{
                      const done=!!h.completions?.[today],streak=h.streak||0,isCel=celebrating===h.id;
                      return(
                        <div key={h.id}>
                          {idx>0&&<div style={{height:1,background:"#F2F2F7",marginLeft:68}}/>}
                          <div className={isCel?"pop":""} style={{padding:"13px 16px",display:"flex",alignItems:"center",gap:14,cursor:"pointer",transition:"background .15s",WebkitTapHighlightColor:"transparent"}}
                            onClick={()=>toggle(h.id)}>
                            <div style={{width:44,height:44,borderRadius:12,flexShrink:0,background:done?cat.color:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center",fontSize:done?18:22,transition:"all .2s",fontWeight:700,color:done?"#fff":undefined}}>
                              {done?"✓":h.icon}
                            </div>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:16,fontWeight:500,color:done?"#8E8E93":"#1C1C1E",textDecoration:done?"line-through":"none",letterSpacing:-.2}}>{h.name}</div>
                              <div style={{display:"flex",alignItems:"center",gap:8,marginTop:3}}>
                                <span style={{fontSize:12,color:"#C7C7CC"}}>⏰ {h.time}</span>
                                {streak>0&&<span style={{fontSize:12,fontWeight:600,color:streak>=7?"#FF9500":cat.color,display:"flex",alignItems:"center",gap:2}}><span style={{animation:streak>=7?"flame 1s infinite":"",fontSize:11}}>🔥</span>{streak}日</span>}
                                {h.voiceOn&&<span style={{fontSize:12,color:isQuiet?"#C7C7CC":cat.color}}>🔊</span>}
                              </div>
                            </div>
                            <button onClick={e=>{e.stopPropagation();setShowDetail(habits.find(x=>x.id===h.id));}} style={{background:"none",border:"none",color:"#C7C7CC",fontSize:22,cursor:"pointer",padding:"2px 4px",lineHeight:1,fontWeight:300}}>›</button>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  </div>
                );
              })}
              <button onClick={()=>setShowAdd(true)} style={{width:"100%",padding:"15px",background:"#fff",border:"none",borderRadius:16,color:"#007AFF",fontSize:15,fontWeight:500,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:8,marginBottom:8,boxShadow:"0 1px 3px rgba(0,0,0,.08)",letterSpacing:-.2}}>+ 習慣を追加する</button>
            </div>
          </div>
        )}

        {/* ══════════════ ANALYTICS ══════════════ */}
        {tab==="analytics" && (
          <div style={{padding:"60px 16px 100px"}} className="fade-in">
            <h2 style={{fontSize:34,fontWeight:700,marginBottom:4,color:"#1C1C1E",letterSpacing:-.5}}>分析</h2>
            <div style={{fontSize:14,color:"#8E8E93",marginBottom:24,letterSpacing:-.2}}>過去7日間のパフォーマンス</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:24}}>
              {[{label:"今日の達成率",value:`${totalRate}%`,icon:"🎯",color:"#007AFF"},{label:"最長チェーン",value:`${maxStreak}日`,icon:"🔥",color:"#FF9500"},{label:"習慣の数",value:`${habits.length}個`,icon:"📋",color:"#34C759"},{label:"完了習慣",value:`${totalDone}個`,icon:"✅",color:"#AF52DE"}].map(s=>(
                <div key={s.label} style={{background:"#fff",borderRadius:16,padding:"16px",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                  <div style={{fontSize:24,marginBottom:8}}>{s.icon}</div>
                  <div style={{fontSize:26,fontWeight:700,color:s.color,letterSpacing:-.5}}>{s.value}</div>
                  <div style={{fontSize:12,color:"#8E8E93",marginTop:4,fontWeight:500}}>{s.label}</div>
                </div>
              ))}
            </div>
            <div style={{background:"#fff",borderRadius:16,padding:"20px",marginBottom:16,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
              <div style={{fontSize:15,fontWeight:600,marginBottom:16,color:"#1C1C1E",letterSpacing:-.2}}>週間チェックイン</div>
              <div style={{display:"grid",gridTemplateColumns:"110px repeat(7,1fr)",gap:6,alignItems:"center"}}>
                <div/>
                {last7.map((d,i)=>(
                  <div key={i} style={{textAlign:"center"}}>
                    <div style={{fontSize:10,color:"#BBB",marginBottom:4}}>{DAYS[d.getDay()]}</div>
                    <div style={{fontSize:11,fontWeight:700,color:dateKey(d)===today?"#6C8EFF":"#CCC"}}>{d.getDate()}</div>
                  </div>
                ))}
                {habits.map(h=>(
                  <>
                    <div key={h.id+"l"} style={{fontSize:11,color:"#666",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{h.icon} {h.name}</div>
                    {last7.map((d,i)=>{
                      const done=!!h.completions?.[dateKey(d)],cat=CATS[h.cat];
                      return <div key={h.id+i} style={{width:26,height:26,borderRadius:7,margin:"0 auto",background:done?cat.color:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,border:dateKey(d)===today?`2px solid ${cat.color}`:"2px solid transparent"}}>{done?"✓":""}</div>;
                    })}
                  </>
                ))}
              </div>
            </div>
            <div style={{background:"#fff",borderRadius:16,padding:"20px",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
              <div style={{fontSize:15,fontWeight:600,marginBottom:16,color:"#1C1C1E",letterSpacing:-.2}}>カテゴリ別 今週の達成率</div>
              {Object.entries(CATS).map(([key,cat])=>{
                const catH=habits.filter(h=>h.cat===key);
                if(!catH.length) return null;
                const rate=Math.round(catH.reduce((a,h)=>a+last7.filter(d=>h.completions?.[dateKey(d)]).length,0)/(catH.length*7)*100);
                return(
                  <div key={key} style={{marginBottom:14}}>
                    <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
                      <span style={{fontSize:13,fontWeight:700,color:"#555"}}>{cat.label}</span>
                      <span style={{fontSize:13,fontWeight:800,color:cat.color}}>{rate}%</span>
                    </div>
                    <div style={{height:8,background:cat.pastel,borderRadius:99}}>
                      <div style={{height:"100%",width:`${rate}%`,background:cat.color,borderRadius:99,transition:"width .6s ease"}}/>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════ SETTINGS ══════════════ */}
        {tab==="settings" && (
          <div style={{padding:"60px 16px 100px"}} className="fade-in">
            <h2 style={{fontSize:34,fontWeight:700,marginBottom:4,color:"#1C1C1E",letterSpacing:-.5}}>設定</h2>
            <div style={{fontSize:14,color:"#8E8E93",marginBottom:24,letterSpacing:-.2}}>音声・通知・静音タイム</div>

            {/* 🎙️ 音声エンジン設定 */}
            <div style={{background:"#fff",borderRadius:16,padding:"18px 20px",marginBottom:12,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <div style={{width:38,height:38,borderRadius:10,background:"#AF52DE",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>🎙️</div>
                  <div>
                    <div style={{fontSize:15,fontWeight:600,color:"#1C1C1E",letterSpacing:-.2}}>音声リマインド</div>
                    <div style={{fontSize:12,color:speechOK?"#34C759":"#FF3B30",marginTop:1,fontWeight:500}}>{speechOK?"対応済み":"非対応"}</div>
                  </div>
                </div>
                <Toggle on={settings.voiceEnabled} onChange={()=>setSettings({...settings,voiceEnabled:!settings.voiceEnabled})}/>
              </div>

              {settings.voiceEnabled && speechOK && (
                <>
                  <Slider label="音量 🔊" value={settings.voiceVolume} min={0} max={1} step={0.1} onChange={v=>setSettings({...settings,voiceVolume:v})} color="#007AFF" display={`${Math.round(settings.voiceVolume*100)}%`}/>
                  <Slider label="速さ ⚡" value={settings.voiceRate}   min={0.5} max={2} step={0.1} onChange={v=>setSettings({...settings,voiceRate:v})}   color="#AF52DE" display={`${settings.voiceRate.toFixed(1)}x`}/>
                  <Slider label="音程 🎵" value={settings.voicePitch}  min={0.5} max={2} step={0.1} onChange={v=>setSettings({...settings,voicePitch:v})}  color="#34C759" display={`${settings.voicePitch.toFixed(1)}`}/>
                  {voices.length>0&&(
                    <div style={{marginBottom:16}}>
                      <div style={{fontSize:13,fontWeight:700,color:"#555",marginBottom:8}}>🎤 音声キャラクター</div>
                      <select value={settings.voiceIdx} onChange={e=>setSettings({...settings,voiceIdx:Number(e.target.value)})}
                        style={{width:"100%",padding:"10px 14px",border:"2px solid #EEF1FF",borderRadius:12,fontSize:13,color:"#333",background:"#F9F9FF"}}>
                        {voices.map((v,i)=><option key={i} value={i}>{v.name} ({v.lang})</option>)}
                      </select>
                    </div>
                  )}
                  <button onClick={()=>speak(voiceMsg.preview(),{volume:settings.voiceVolume,rate:settings.voiceRate,pitch:settings.voicePitch,voiceIdx:settings.voiceIdx})} style={{
                    width:"100%",padding:"13px",border:"none",borderRadius:12,
                    background:speaking?"#FF3B30":"#007AFF",
                    color:"#fff",fontSize:15,fontWeight:600,cursor:"pointer",
                    display:"flex",alignItems:"center",justifyContent:"center",gap:10,
                    letterSpacing:-.2,transition:"background .2s",
                  }}>
                    {speaking?<><Waveform color="#fff" size={16}/>読み上げ中…</>:<>🔊 テスト再生</>}
                  </button>
                </>
              )}
            </div>

            {/* 通知・静音 */}
            <div style={{background:"#fff",borderRadius:16,padding:"18px 20px",marginBottom:12,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
              <div style={{fontSize:15,fontWeight:600,marginBottom:16,color:"#1C1C1E",letterSpacing:-.2}}>🔔 通知 & 静音タイム</div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
                <div>
                  <div style={{fontSize:14,fontWeight:700,color:"#444"}}>ブラウザ通知</div>
                  <div style={{fontSize:12,color:"#999",marginTop:2}}>{notifPerm==="granted"?"✅ 許可済み":"❌ 未許可"}</div>
                </div>
                {notifPerm!=="granted"&&<button onClick={requestNotif} style={{background:"#007AFF",color:"#fff",border:"none",borderRadius:10,padding:"9px 16px",fontSize:14,fontWeight:500,cursor:"pointer",letterSpacing:-.2}}>許可する</button>}
              </div>
              <div style={{fontSize:13,fontWeight:700,color:"#444",marginBottom:10}}>🌙 静音タイム（音声＋通知を自動OFF）</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
                {[["quietStart","開始"],["quietEnd","終了"]].map(([key,label])=>(
                  <div key={key}>
                    <div style={{fontSize:12,color:"#999",marginBottom:6}}>{label}</div>
                    <input type="time" value={settings[key]} onChange={e=>setSettings({...settings,[key]:e.target.value})}
                      style={{width:"100%",padding:"10px 12px",border:"2px solid #EEF1FF",borderRadius:12,fontSize:15,fontWeight:700,color:"#333",background:"#F7F8FC"}}/>
                  </div>
                ))}
              </div>
              <div style={{padding:"10px 14px",background:isQuiet?"#FFF3E0":"#EEF1FF",borderRadius:12,fontSize:12,color:isQuiet?"#E88A00":"#6C8EFF",fontWeight:600}}>
                {isQuiet?`🌙 静音タイム中 — 音声・通知OFF`:`☀️ 通知可能（${settings.quietStart}〜${settings.quietEnd} はOFF）`}
              </div>
            </div>

            {/* 習慣別音声ON/OFF */}
            <div style={{background:"#fff",borderRadius:16,padding:"18px 20px",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
              <div style={{fontSize:15,fontWeight:600,marginBottom:4,color:"#1C1C1E",letterSpacing:-.2}}>📋 習慣別 音声</div>
              <div style={{fontSize:12,color:"#8E8E93",marginBottom:16,fontWeight:400}}>個別に音声リマインドを切り替えられます</div>
              {habits.map(h=>{
                const cat=CATS[h.cat];
                return(
                  <div key={h.id} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 0",borderBottom:"1px solid #F5F5F8"}}>
                    <div style={{width:36,height:36,borderRadius:12,background:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>{h.icon}</div>
                    <div style={{flex:1}}>
                      <div style={{fontSize:14,fontWeight:700,color:"#333"}}>{h.name}</div>
                      <div style={{fontSize:11,color:cat.color}}>{cat.label}</div>
                    </div>
                    <Toggle on={h.voiceOn} onChange={()=>toggleVoice(h.id)} color={cat.color}/>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════ BOTTOM NAV ══════════════ */}
        <div style={{position:"fixed",bottom:0,left:"50%",transform:"translateX(-50%)",width:"100%",maxWidth:430,background:"rgba(249,249,249,.94)",backdropFilter:"blur(20px)",WebkitBackdropFilter:"blur(20px)",borderTop:"1px solid rgba(0,0,0,.1)",display:"grid",gridTemplateColumns:"1fr 1fr 1fr",padding:`10px 0 max(16px,env(safe-area-inset-bottom))`,zIndex:50}}>
          {[["home","house.fill","🏠","ホーム"],["analytics","chart.bar.fill","📊","分析"],["settings","gearshape.fill","⚙️","設定"]].map(([key,,icon,label])=>(
            <button key={key} onClick={()=>setTab(key)} style={{background:"none",border:"none",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",gap:2,color:tab===key?"#007AFF":"#8E8E93",transition:"color .15s"}}>
              <span style={{fontSize:24,lineHeight:1}}>{icon}</span>
              <span style={{fontSize:10,fontWeight:500,letterSpacing:-.1}}>{label}</span>
            </button>
          ))}
        </div>

        {/* ══════════════ 🎙️ 音声パネル ══════════════ */}
        {showVoice && (
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:200,backdropFilter:"blur(8px)",WebkitBackdropFilter:"blur(8px)"}} onClick={e=>{if(e.target===e.currentTarget)setShowVoice(false);}}>
            <div className="slide-up" style={{background:"#F2F2F7",borderRadius:"20px 20px 0 0",padding:"12px 0 max(32px,env(safe-area-inset-bottom))",width:"100%",maxWidth:430}}>
              <div style={{width:36,height:5,background:"rgba(0,0,0,.18)",borderRadius:99,margin:"0 auto 16px"}}/>
              <div style={{padding:"0 20px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:4}}>
                <div style={{fontSize:20,fontWeight:700,color:"#1C1C1E",letterSpacing:-.4}}>🎙️ 音声リマインド</div>
                <Toggle on={settings.voiceEnabled} onChange={()=>setSettings({...settings,voiceEnabled:!settings.voiceEnabled})}/>
              </div>
              <div style={{fontSize:13,color:"#8E8E93",marginBottom:16,fontWeight:400}}>静音タイムは自動で尊重されます</div>

              {/* ステータスバナー */}
              <div style={{background:isQuiet?"#FFF3E0":settings.voiceEnabled?"linear-gradient(135deg,#EEF1FF,#F3EEFF)":"#F5F5F8",borderRadius:16,padding:"12px 16px",marginBottom:20,display:"flex",alignItems:"center",gap:12}}>
                <span style={{fontSize:28}}>{isQuiet?"🌙":settings.voiceEnabled?"🔊":"🔇"}</span>
                <div>
                  <div style={{fontSize:13,fontWeight:700,color:isQuiet?"#E88A00":settings.voiceEnabled?"#6C8EFF":"#999"}}>
                    {isQuiet?`静音タイム中 (${settings.quietStart}〜${settings.quietEnd})`:settings.voiceEnabled?"音声リマインド 有効":"音声リマインド 無効"}
                  </div>
                  {!isQuiet&&settings.voiceEnabled&&<div style={{fontSize:11,color:"#AAA",marginTop:2}}>習慣完了時・リマインド送信時に読み上げます</div>}
                </div>
                {speaking&&<div style={{marginLeft:"auto"}}><Waveform color="#6C8EFF" size={18}/></div>}
              </div>

              {/* 習慣リスト */}
              <div style={{fontSize:13,fontWeight:700,color:"#444",marginBottom:12}}>📢 今すぐリマインドを読み上げる</div>
              <div style={{display:"flex",flexDirection:"column",gap:8,maxHeight:300,overflowY:"auto"}}>
                {habits.map(h=>{
                  const cat=CATS[h.cat],done=!!h.completions?.[today];
                  const canSpeak=!isQuiet&&settings.voiceEnabled&&speechOK&&h.voiceOn&&!done;
                  return(
                    <div key={h.id} style={{display:"flex",alignItems:"center",gap:12,padding:"10px 14px",background:done?cat.pastel:"#F9F9FF",borderRadius:14,border:`1.5px solid ${done?cat.color+"40":"#F0F0F8"}`}}>
                      <span style={{fontSize:20}}>{h.icon}</span>
                      <div style={{flex:1}}>
                        <div style={{fontSize:14,fontWeight:700,color:done?"#999":"#333",textDecoration:done?"line-through":"none"}}>{h.name}</div>
                        <div style={{fontSize:11,color:cat.color,marginTop:2}}>⏰ {h.time} {h.voiceOn?"· 🔊 音声ON":""}</div>
                      </div>
                      {!done?(
                        <button onClick={()=>{if(canSpeak)voiceSpeak(voiceMsg.remind(h.name));}} style={{
                          background:canSpeak?`linear-gradient(135deg,${cat.color},${cat.dark})`:"#EEE",
                          border:"none",borderRadius:10,padding:"8px 14px",
                          color:canSpeak?"#fff":"#BBB",fontSize:12,fontWeight:700,
                          cursor:canSpeak?"pointer":"default",transition:"all .2s",
                        }}>▶ 読む</button>
                      ):(
                        <span style={{fontSize:22}}>✅</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* テスト再生ボタン */}
              <button onClick={()=>speak(voiceMsg.preview(),{volume:settings.voiceVolume,rate:settings.voiceRate,pitch:settings.voicePitch,voiceIdx:settings.voiceIdx})} style={{
                width:"100%",padding:"14px",marginTop:16,border:"none",borderRadius:16,
                background:speaking?"linear-gradient(135deg,#FF6B9D,#B48BFF)":"linear-gradient(135deg,#6C8EFF,#B48BFF)",
                color:"#fff",fontSize:14,fontWeight:800,cursor:"pointer",
                display:"flex",alignItems:"center",justifyContent:"center",gap:10,
                boxShadow:"0 4px 16px rgba(108,142,255,.3)",
              }}>
                {speaking?<><Waveform color="#fff" size={16}/>読み上げ中… (停止)</> : <>🔊 音声テスト再生</>}
              </button>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════ 習慣追加モーダル ══════════════ */}
        {showAdd && (
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:200,backdropFilter:"blur(8px)",WebkitBackdropFilter:"blur(8px)"}} onClick={e=>{if(e.target===e.currentTarget)setShowAdd(false);}}>
            <div className="slide-up" style={{background:"#F2F2F7",borderRadius:"20px 20px 0 0",padding:"12px 16px max(32px,env(safe-area-inset-bottom))",width:"100%",maxWidth:430}}>
              <div style={{width:36,height:5,background:"rgba(0,0,0,.18)",borderRadius:99,margin:"0 auto 16px"}}/>
              <div style={{fontSize:20,fontWeight:700,marginBottom:16,color:"#1C1C1E",letterSpacing:-.4}}>新しい習慣</div>
              <div style={{display:"flex",gap:10,marginBottom:12}}>
                <input value={addForm.icon} onChange={e=>setAddForm({...addForm,icon:e.target.value})} style={{width:52,textAlign:"center",fontSize:24,border:"none",borderRadius:12,padding:"10px 6px",background:"#fff",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}/>
                <input value={addForm.name} onChange={e=>setAddForm({...addForm,name:e.target.value})} placeholder="習慣の名前を入力…" onKeyDown={e=>e.key==="Enter"&&addHabit()} style={{flex:1,border:"none",borderRadius:12,padding:"10px 14px",fontSize:15,color:"#1C1C1E",background:"#fff",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}/>
              </div>
              <div style={{background:"#fff",borderRadius:14,marginBottom:12,overflow:"hidden",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                <div style={{fontSize:12,color:"#8E8E93",padding:"10px 14px 4px",fontWeight:500,textTransform:"uppercase",letterSpacing:.3}}>カテゴリ</div>
                {Object.entries(CATS).map(([key,cat],idx,arr)=>(
                  <div key={key}>
                    {idx>0&&<div style={{height:1,background:"#F2F2F7",marginLeft:14}}/>}
                    <div onClick={()=>setAddForm({...addForm,cat:key})} style={{padding:"12px 14px",display:"flex",alignItems:"center",gap:12,cursor:"pointer"}}>
                      <div style={{width:28,height:28,borderRadius:8,background:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center"}}><div style={{width:10,height:10,borderRadius:"50%",background:cat.color}}/></div>
                      <span style={{flex:1,fontSize:15,color:"#1C1C1E",fontWeight:400,letterSpacing:-.2}}>{cat.label}</span>
                      {addForm.cat===key&&<span style={{color:cat.color,fontSize:18}}>✓</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:16}}>
                <div style={{background:"#fff",borderRadius:14,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                  <div style={{fontSize:12,color:"#8E8E93",marginBottom:6,fontWeight:500}}>時刻</div>
                  <input type="time" value={addForm.time} onChange={e=>setAddForm({...addForm,time:e.target.value})} style={{width:"100%",padding:"4px 0",border:"none",fontSize:15,fontWeight:600,color:"#1C1C1E",background:"transparent"}}/>
                </div>
                <div style={{background:"#fff",borderRadius:14,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,.08)",display:"flex",flexDirection:"column",justifyContent:"space-between"}}>
                  <div style={{fontSize:12,color:"#8E8E93",marginBottom:6,fontWeight:500}}>音声リマインド</div>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                    <span style={{fontSize:13,fontWeight:500,color:addForm.voiceOn?"#34C759":"#8E8E93"}}>{addForm.voiceOn?"ON":"OFF"}</span>
                    <Toggle on={addForm.voiceOn} onChange={()=>setAddForm({...addForm,voiceOn:!addForm.voiceOn})}/>
                  </div>
                </div>
              </div>
              <button onClick={addHabit} disabled={!addForm.name.trim()} style={{width:"100%",padding:"15px",background:addForm.name.trim()?"#007AFF":"#E5E5EA",color:addForm.name.trim()?"#fff":"#8E8E93",border:"none",borderRadius:14,fontSize:16,fontWeight:600,cursor:addForm.name.trim()?"pointer":"default",letterSpacing:-.2,transition:"all .2s"}}>追加する</button>
            </div>
          </div>
        )}

        {/* ══════════════ 習慣詳細モーダル ══════════════ */}
        {showDetail && (()=>{
          const h=showDetail,cat=CATS[h.cat],streak=h.streak||0,last14=getLast(14);
          const canSpeak=!isQuiet&&settings.voiceEnabled&&speechOK&&h.voiceOn;
          return(
            <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:200,backdropFilter:"blur(8px)",WebkitBackdropFilter:"blur(8px)"}} onClick={e=>{if(e.target===e.currentTarget)setShowDetail(null);}}>
              <div className="slide-up" style={{background:"#F2F2F7",borderRadius:"20px 20px 0 0",padding:"12px 16px max(32px,env(safe-area-inset-bottom))",width:"100%",maxWidth:430}}>
                <div style={{width:36,height:5,background:"rgba(0,0,0,.18)",borderRadius:99,margin:"0 auto 16px"}}/>
                <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:16}}>
                  <div style={{width:52,height:52,borderRadius:14,background:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center",fontSize:26}}>{h.icon}</div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:20,fontWeight:700,color:"#1C1C1E",letterSpacing:-.4}}>{h.name}</div>
                    <div style={{fontSize:13,color:cat.color,fontWeight:500,marginTop:2}}>{cat.label} · {h.time}</div>
                  </div>
                  <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
                    <Toggle on={h.voiceOn} onChange={()=>{toggleVoice(h.id);setShowDetail({...h,voiceOn:!h.voiceOn});}}/>
                    <span style={{fontSize:10,color:h.voiceOn?"#34C759":"#8E8E93",fontWeight:500}}>{h.voiceOn?"音声ON":"OFF"}</span>
                  </div>
                </div>
                <div style={{background:"#fff",borderRadius:16,padding:"16px 20px",marginBottom:12,display:"flex",alignItems:"center",gap:16,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>
                  <div style={{fontSize:44,animation:streak>=7?"flame 1s infinite":""}}>{streak>=7?"🔥":"🔗"}</div>
                  <div>
                    <div style={{fontSize:38,fontWeight:700,color:cat.color,lineHeight:1,letterSpacing:-1}}>{streak}</div>
                    <div style={{fontSize:13,color:"#8E8E93",marginTop:4,fontWeight:500}}>日連続チェーン</div>
                    {streak>=3&&<div style={{fontSize:12,color:cat.color,marginTop:2,fontWeight:500}}>素晴らしい！続けよう 💪</div>}
                  </div>
                </div>
                <div style={{marginBottom:20}}>
                  <div style={{fontSize:13,fontWeight:700,color:"#666",marginBottom:10}}>過去14日間</div>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:6}}>
                    {last14.map((d,i)=>{
                      const dk=dateKey(d),done=!!h.completions?.[dk];
                      return(
                        <div key={i} style={{textAlign:"center"}}>
                          <div style={{fontSize:10,color:"#CCC",marginBottom:4}}>{DAYS[d.getDay()]}</div>
                          <div style={{width:34,height:34,borderRadius:10,margin:"0 auto",background:done?cat.color:cat.pastel,display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,fontWeight:700,color:done?"#fff":cat.color,border:dk===today?`2px solid ${cat.color}`:"2px solid transparent"}}>{done?"✓":""}</div>
                          <div style={{fontSize:10,color:"#CCC",marginTop:3}}>{d.getDate()}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <button onClick={()=>canSpeak&&voiceSpeak(voiceMsg.remind(h.name))} style={{
                  width:"100%",padding:"14px",marginBottom:10,border:"none",borderRadius:14,
                  background:canSpeak?cat.color:"#E5E5EA",
                  color:canSpeak?"#fff":"#8E8E93",fontSize:15,fontWeight:600,cursor:canSpeak?"pointer":"default",
                  display:"flex",alignItems:"center",justifyContent:"center",gap:10,transition:"all .2s",letterSpacing:-.2,
                }}>
                  {speaking?<><Waveform color="#fff" size={16}/>読み上げ中…</>:<>🎙️ 音声リマインドを読み上げる</>}
                </button>
                <button onClick={()=>deleteHabit(h.id)} style={{width:"100%",padding:"14px",background:"#fff",border:"none",borderRadius:14,color:"#FF3B30",fontSize:15,fontWeight:600,cursor:"pointer",letterSpacing:-.2,boxShadow:"0 1px 3px rgba(0,0,0,.08)"}}>この習慣を削除</button>
              </div>
            </div>
          );
        })()}

        {/* ══════════════ 通知パネル ══════════════ */}
        {showNotif && (
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:200,backdropFilter:"blur(8px)",WebkitBackdropFilter:"blur(8px)"}} onClick={e=>{if(e.target===e.currentTarget)setShowNotif(false);}}>
            <div className="slide-up" style={{background:"#F2F2F7",borderRadius:"20px 20px 0 0",padding:"12px 16px max(32px,env(safe-area-inset-bottom))",width:"100%",maxWidth:430}}>
              <div style={{width:36,height:5,background:"rgba(0,0,0,.18)",borderRadius:99,margin:"0 auto 16px"}}/>
              <div style={{fontSize:20,fontWeight:700,marginBottom:4,color:"#1C1C1E",letterSpacing:-.4}}>🔔 通知</div>
              <div style={{fontSize:13,color:"#999",marginBottom:16}}>静音タイムは音声・通知ともに自動OFFです</div>
              <div style={{background:isQuiet?"#FFF3E0":"#EEF1FF",borderRadius:16,padding:"12px 16px",marginBottom:20,fontSize:13,color:isQuiet?"#E88A00":"#6C8EFF",fontWeight:600}}>
                {isQuiet?`🌙 静音タイム中 (${settings.quietStart}〜${settings.quietEnd})`:`☀️ 通知送信可能な時間帯です`}
              </div>
              {notifPerm!=="granted"?(
                <button onClick={requestNotif} style={{width:"100%",padding:"15px",background:"#007AFF",border:"none",borderRadius:14,color:"#fff",fontSize:16,fontWeight:600,cursor:"pointer",letterSpacing:-.2}}>通知を許可する 🔔</button>
              ):(
                habits.map(h=>{
                  const cat=CATS[h.cat];
                  return(
                    <div key={h.id} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 0",borderBottom:"1px solid #F5F5F8"}}>
                      <span style={{fontSize:20}}>{h.icon}</span>
                      <div style={{flex:1}}>
                        <div style={{fontSize:14,fontWeight:700,color:"#333"}}>{h.name}</div>
                        <div style={{fontSize:11,color:cat.color}}>⏰ {h.time} {h.voiceOn?"🔊":""}</div>
                      </div>
                      <div style={{display:"flex",gap:6}}>
                        <button onClick={()=>sendNotif(h)} style={{background:cat.pastel,border:"none",borderRadius:10,padding:"6px 10px",color:cat.dark,fontSize:12,fontWeight:700,cursor:"pointer"}}>🔔</button>
                        <button onClick={()=>voiceSpeak(voiceMsg.remind(h.name))} disabled={isQuiet||!settings.voiceEnabled} style={{background:!isQuiet&&settings.voiceEnabled?cat.color:"#EEE",border:"none",borderRadius:10,padding:"6px 10px",color:!isQuiet&&settings.voiceEnabled?"#fff":"#BBB",fontSize:12,fontWeight:700,cursor:"pointer"}}>🎙️</button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

      </div>
    </>
  );
}
