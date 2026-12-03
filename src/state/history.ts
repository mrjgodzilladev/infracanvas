export class History<T> {
 private past:T[]=[];
 private future:T[]=[];
 get canUndo(){return this.past.length>0;}
 get canRedo(){return this.future.length>0;}
 record(previous:T){
  this.past.push(previous);
  if(this.past.length>50)this.past.shift();
  this.future=[];
 }
 undo(current:T):T|undefined{
  const previous=this.past.pop();
  if(previous!==undefined)this.future.push(current);
  return previous;
 }
 redo(current:T):T|undefined{
  const next=this.future.pop();
  if(next!==undefined)this.past.push(current);
  return next;
 }
}
