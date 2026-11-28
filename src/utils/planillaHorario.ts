export function minutosHora(s:string|null|undefined):number {
  if(!s)return 0;
  const [h,m]=s.split(':').map(Number);
  return h*60+m;
}
export function salidaPorDuracion(entrada:string,netos:number,refrigerio:number){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(entrada)||!Number.isInteger(netos)||!Number.isInteger(refrigerio)||netos<=0||refrigerio<0||netos+refrigerio>1440)return null;
  const fin=minutosHora(entrada)+netos+refrigerio;
  return {salida:`${String(Math.floor(fin%1440/60)).padStart(2,'0')}:${String(fin%60).padStart(2,'0')}`,salida_dia_siguiente:fin>=1440};
}
export function minutosNetos(entrada:string|null,salida:string|null,siguiente:boolean,refrigerio:number){
  return entrada&&salida?minutosHora(salida)-minutosHora(entrada)+(siguiente?1440:0)-refrigerio:0;
}
