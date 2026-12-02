"use client";
import { useEffect, useId, useRef, useState, type SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";

export default function NoraSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const {className, style, children, disabled, multiple, size, id, ...rest} = props;
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [open,setOpen] = useState(false);
  const [rect,setRect] = useState({left:0,top:0,width:0,maxHeight:240});
  const [options,setOptions] = useState<{value:string;label:string;disabled:boolean;group:string}[]>([]);
  const [selected,setSelected] = useState("");
  const sync = () => {
    const el = native.current;
    if (!el) return;
    setSelected(el.value);
    const next = Array.from(el.options).map(o=>({value:o.value,label:o.label,disabled:o.disabled || (o.parentElement instanceof HTMLOptGroupElement && o.parentElement.disabled),group:o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : ""}));
    setOptions(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next);
  };
  useEffect(sync);
  useEffect(()=>{
    if(!open)return;
    const close=(e:PointerEvent)=>{if(!popup.current?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))setOpen(false)};
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus()}};
    const reposition=()=>setOpen(false);
    document.addEventListener("pointerdown",close);document.addEventListener("keydown",escape);
    window.addEventListener("resize",reposition);window.addEventListener("scroll",reposition);
    popup.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled),button:not(:disabled)')?.focus();
    return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",escape);window.removeEventListener("resize",reposition);window.removeEventListener("scroll",reposition)};
  },[open]);
  function show(){
    const b=trigger.current?.getBoundingClientRect();if(!b)return;
    const width=Math.min(Math.max(b.width,180),window.innerWidth-16);
    const below=window.innerHeight-b.bottom-12;
    const above=b.top-12;
    const h=Math.min(320,Math.max(below,above));
    setRect({left:Math.max(8,Math.min(b.left,window.innerWidth-width-8)),top:below>=Math.min(240,above)?b.bottom+4:Math.max(8,b.top-h-4),width,maxHeight:h});setOpen(true);
  }
  function choose(value:string){
    const el=native.current;if(!el)return;
    el.value=value;el.dispatchEvent(new Event("change",{bubbles:true}));sync();setOpen(false);trigger.current?.focus();
  }
  if(multiple || (size && size>1))return <select {...props}/>;
  return <span className="relative inline-block min-w-0 max-w-full w-full" style={style}>
    <select {...rest} ref={native} disabled={disabled} aria-hidden="true" tabIndex={-1} className="absolute inset-0 h-full w-full opacity-0 pointer-events-none" onChange={e=>{props.onChange?.(e);sync()}}>{children}</select>
    <button id={id} ref={trigger} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?uid:undefined} aria-label={props["aria-label"]} aria-labelledby={props["aria-labelledby"]} className={(className??"rounded-xl bg-[var(--p-bg)] px-3 py-2")+" flex min-h-11 w-full min-w-0 items-center justify-between gap-2 text-left disabled:opacity-50"} onClick={()=>open?setOpen(false):show()} onKeyDown={e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();show()}}}><span className="min-w-0 truncate">{options.find(o=>o.value===selected)?.label??"Seleccionar"}</span><span aria-hidden="true" className="shrink-0">⌄</span></button>
    {open && createPortal(<div id={uid} ref={popup} role="listbox" aria-label={props["aria-label"]??"Opciones"} style={{position:"fixed",...rect,zIndex:9999,background:"var(--p-surface, white)",color:"var(--p-ink, #171717)"}} className="overflow-y-auto rounded-2xl border border-black/10 p-1.5 shadow-xl" onKeyDown={e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();const buttons=Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")??[]);const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus()}}}>{options.map((o,i)=><div key={i}>{o.group && o.group!==options[i-1]?.group && <div className="px-3 py-2 text-xs opacity-60">{o.group}</div>}<button type="button" role="option" aria-selected={o.value===selected} disabled={o.disabled} onClick={()=>choose(o.value)} className={"flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm disabled:opacity-40 "+(o.value===selected?"bg-black/[0.07] font-semibold":"hover:bg-black/[0.04]")}><span>{o.label}</span>{o.value===selected&&<span aria-hidden>✓</span>}</button></div>)}</div>,document.body)}
  </span>;
}
