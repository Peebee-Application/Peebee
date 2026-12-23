"use client";
/* eslint-disable @next/next/no-img-element */
import { BarChart3, LockKeyhole, MessageCircle, Newspaper, Pin, Send } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

const tiers = ["Free member","Standard member","VIP member","Organizer"] as const;
const audiences = ["All members","Standard and above","VIP and organizers"] as const;
const publishOptions = ["All members publish", "Standard and above publish", "VIP and organizers publish", "Organizers publish"] as const;
const commentOptions = ["Open comments", "Standard comments", "VIP comments", "Organizer comments", "Comments off"] as const;
const postTypes = ["Short article", "Announcement", "Poll", "Pinned offer"] as const;
type PostType = typeof postTypes[number];
type Post = { id: number; title: string; text: string; audience: number; comments: number; type: PostType; options?: string[]; image?: string };
type Message = { name: string; text: string };

export function ClarionGroupRoom({ joined, growers, image, info }: { joined: boolean; growers: boolean; image: string; info?: ReactNode }) {
  const id = useId();
  const [role, roleTo] = useState(0);
  const [view, show] = useState<"posts"|"chat"|"info">("chat");
  const [publishFrom, setPublishFrom] = useState(3);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reserved, setReserved] = useState(false);
  const [votes, setVotes] = useState<Record<number,number>>({});
  const [notes, setNotes] = useState<Record<number,string[]>>({});
  const [created, create] = useState<Post[]>([]);
  const [compose, setCompose] = useState(false);
  const [postType, setPostType] = useState<PostType>("Short article");
  const [audience, setAudience] = useState(0);
  const [commentRule, setCommentRule] = useState(0);
  const [notice, setNotice] = useState("");
  const canPublish = joined && role >= publishFrom;
  const poll = postType === "Poll";
  const defaultPosts: Post[] = [
    {id:-1,type:"Poll",title:growers ? "What should we grow next?" : "Pick the next meetup topic",text:"Choose the topic for next time.",audience:0,comments:0,options:growers ? ["Compost at home","Natural pest control","Kitchen garden planning"] : ["Introductions","Share skills","Plan an outing"]},
    {id:-2,type:"Announcement",title:growers ? "Get your seedlings ready for Saturday" : "Getting ready for our next meetup",text:growers ? "Water the trays in the morning and keep them under light shade until pickup." : "Check the latest update and bring one suggestion to discuss.",audience:0,comments:0,image},
    {id:-3,type:"Short article",title:"VIP workshop notes",text:"Grace’s follow-up: start with one small trial, and share your observations at our next session.",audience:2,comments:2,image},
  ];
  const sampleMessages: Message[] = growers ? [{name:"Grace",text:"Are the seed packs the same mix as last time?"},{name:"Daniel",text:"Yes. Pick up Saturday morning at the staffed sample garden desk."}] : [{name:"Grace",text:"Welcome! Check the posts for the latest updates."}];
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPublish || (postType === "Pinned offer" && role !== 3)) return;
    const data = new FormData(event.currentTarget);
    const get=(name:string)=>String(data.get(name)??"").trim();
    const title=get("title"), text=get("text"), options=[get("first"),get("second")];
    if(!title||!text||(poll&&(!options.every(Boolean)||options[0].toLowerCase()===options[1].toLowerCase()))) {setNotice("Enter a title and text. Polls need two different choices.");return;}
    create(prior=>[{id:(prior[0]?.id??0)+1,title,text,audience,type:postType,comments:commentRule,...(poll?{options}:data.has("thumbnail")?{image}:{})},...prior]);
    setCompose(false);setNotice("Published in Practice.");
  }
  const switchView = (next: "posts"|"chat"|"info") => { show(next);setCompose(false);setNotice(""); };
  return <div className="grp-ui space-y-3">
    <div role="group" aria-label="Group channels" className="grp-segments filter-bar">
      <button className="" aria-label="Open chat" type="button" aria-pressed={view==="chat"} onClick={()=>switchView("chat")}><MessageCircle size={18} aria-hidden />Chat</button>
      <button className="" aria-label="Posts & polls" type="button" aria-pressed={view==="posts"} onClick={()=>switchView("posts")}><Newspaper size={18} aria-hidden />Posts</button>
      {info&&<button type="button" aria-pressed={view==="info"} onClick={()=>switchView("info")}>Info</button>}
    </div>
    {joined&&<div className="grp-panel space-y-2">
      <p className="clr-meta">Practice view · No messages, reservations, or fees go out.</p>
      <div className="grp-choices" role="group" aria-label="Preview membership role">{tiers.map((label,i)=><button key={label} className="grp-choice" type="button" aria-pressed={role===i} onClick={()=>{roleTo(i);setCompose(false);setPostType("Short article");setNotice("");}}>{label}</button>)}</div>
      {role===3&&<div className="grp-choices" role="group" aria-label="Who can publish">
        {publishOptions.map((label, minimum) => <button key={label} className="grp-choice" type="button" aria-pressed={publishFrom === minimum} onClick={() => setPublishFrom(minimum)}>{label}</button>)}
      </div>}
      <p className="clr-meta">Every tier includes chat. Standard and VIP can see additional posts selected by the organizer.</p>
    </div>}
    {growers&&view==="chat"&&<section className="grp-panel space-y-2" aria-label="Pinned seed offer">
      <p className="clr-meta"><Pin size={16} aria-hidden />Pinned offer</p>
      <h4 className="clr-h3">30 seed packs available Saturday</h4>
      <p role="status">{reserved?"17 packs left · Your sample pack is reserved. Collect Saturday morning at the staffed sample garden desk.":"18 packs left"}</p>
      {joined&&<button className="clr-btn clr-btn--gold" type="button" onClick={()=>setReserved(was=>!was)}>{reserved?"Cancel reservation":"Reserve a pack"}</button>}
    </section>}
    {view==="info"?<section aria-label="Group information">{info}</section>:view==="chat" ? <section aria-label="Group chat" className="grp-chat space-y-3">
      <h4 className="clr-h3">Group chat</h4>
      {!joined?<p>Join to read and chat. Free members can participate.</p>:<>
        <ul className="space-y-2" aria-live="polite">{[...sampleMessages,...messages].map((m,i)=><li key={i} className={`grp-message ${m.name==="You"?"grp-message-own":""}`}><span className="grp-avatar" aria-hidden>{m.name.slice(0,1)}</span><div className="grp-bubble"><strong>{m.name}</strong><p>{m.text}</p></div></li>)}</ul>
        <form className="grp-composer field-box" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const text=String(new FormData(form).get("message")??"").trim();if(!joined||!text)return;setMessages(prev=>[...prev,{name:"You",text}]);form.reset();}}>
          <label htmlFor={id+"-message"} className="sr-only">Message the group</label>
          <input className="clr-field min-w-0" id={id+"-message"} name="message" placeholder="Message the group" required maxLength={400}/>
          <button type="submit" className="grp-send" aria-label="Send Practice message"><Send size={18} aria-hidden /></button>
        </form>
      </>}
    </section>:<section aria-label="Posts and polls" className="space-y-3">
      <h4 className="clr-h3">Posts &amp; polls</h4>
      {!joined&&<p>Join to read member posts, vote, or comment.</p>}
      {canPublish&&<button className="clr-btn clr-btn--gold" type="button" onClick={()=>setCompose(v=>!v)}>{compose?"Close composer":"Create post"}</button>}
      {notice&&<p role="status">{notice}</p>}
      {canPublish&&compose&&<form className="grp-chat space-y-3" onSubmit={submit}>
        <div role="group" aria-label="Post type" className="flex flex-wrap gap-2">
          {postTypes.filter(type => type !== "Pinned offer" || role === 3).map(type =>
            <button key={type} className="clr-btn" type="button" aria-pressed={postType === type} onClick={() => setPostType(type)}>{type}</button>
          )}
        </div>
        <label className="block">Title<input className="clr-field" name="title" maxLength={70} required /></label>
        <label className="block">Text<textarea className="clr-field py-3" name="text" maxLength={500} required /></label>
        {poll?<><label className="block">First option<input className="clr-field" name="first" maxLength={45} required /></label><label className="block">Second option<input className="clr-field" name="second" maxLength={45} required /></label></>:<label className="flex items-center gap-2"><input type="checkbox" name="thumbnail" /> Use the group thumbnail</label>}
        <div className="grp-choices" role="group" aria-label="Post audience">{audiences.map((label,i)=><button className="clr-btn" key={label} type="button" aria-pressed={i===audience} onClick={()=>setAudience(i)}>{label}</button>)}</div>
        <div className="grp-choices" role="group" aria-label="Comment access">{commentOptions.map((label,i)=><button className="clr-btn" key={label} type="button" aria-pressed={i===commentRule} onClick={()=>setCommentRule(i)}>{label}</button>)}</div>
        <button className="clr-btn clr-btn--gold" type="submit">Publish Practice post</button>
      </form>}
      {joined&&[...created.filter(post => post.type === "Pinned offer"), ...created.filter(post => post.type !== "Pinned offer"), ...defaultPosts].map(post=><article key={post.id} aria-label={post.title} className="grp-panel grp-post space-y-2 break-words">
        {post.image&&role>=post.audience&&<img className="h-28 w-full rounded-xl object-cover" src={post.image} alt="" />}
        <p className="clr-meta">{post.type === "Pinned offer" && <Pin size={16} aria-hidden />}{post.options&&<BarChart3 size={16} aria-hidden />}{post.type} · {audiences[post.audience]}</p>
        <h4 className="clr-h3">{post.title}</h4>
        {role<post.audience?<p className="clr-meta"><LockKeyhole size={16} aria-hidden />This post is for {audiences[post.audience].toLowerCase()}.</p>:<>
          <p>{post.text}</p>
          {post.options&&<div className="grp-choices" role="group" aria-label="Poll options">{post.options.map((label,i)=><button className="clr-btn" type="button" key={i} aria-pressed={votes[post.id]===i} onClick={()=>setVotes(prev=>({...prev,[post.id]:i}))}>{label}</button>)}{votes[post.id]!==undefined&&<span role="status">Your Practice vote is saved.</span>}</div>}
          {notes[post.id]?.length>0&&<ul className="space-y-1">{notes[post.id].map((text,i)=><li key={i}>{text}</li>)}</ul>}
          {role>=post.comments&&<form className="flex flex-wrap gap-2 items-end" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const text=String(new FormData(form).get("comment")??"").trim();if(!text)return;setNotes(prev=>({...prev,[post.id]:[...(prev[post.id]??[]),text]}));form.reset();}}>
            <label className="min-w-0 flex-1">Add a comment<input className="clr-field" name="comment" maxLength={240} required /></label><button className="clr-btn" type="submit">Post comment</button>
          </form>}
        </>}
      </article>)}
    </section>}
  </div>;
}
