// Procedural room tone and short mechanical transients. Start only on opt-in.
export function cabinAudio(){
  let context:AudioContext|undefined,master:GainNode|undefined,fan:GainNode|undefined,pump:GainNode|undefined
  function tone(frequency:number,gain:GainNode){
    const osc=context!.createOscillator()
    osc.frequency.value=frequency
    osc.connect(gain);osc.start()
  }
  function start(){
    if(!context){
      context=new AudioContext()
      master=context.createGain();master.gain.value=0;master.connect(context.destination)
      fan=context.createGain();fan.gain.value=0;fan.connect(master)
      pump=context.createGain();pump.gain.value=0;pump.connect(master)
      tone(82,fan);tone(165,fan);tone(211,pump);tone(213,pump)
      const source=context.createBufferSource(),buffer=context.createBuffer(1,context.sampleRate*2,context.sampleRate)
      const data=buffer.getChannelData(0)
      for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
      const filter=context.createBiquadFilter()
      filter.type='lowpass';filter.frequency.value=760
      source.buffer=buffer;source.loop=true;source.connect(filter);filter.connect(fan);source.start()
    }
    void context.resume()
  }
  function mix(enabled:boolean,vent:boolean,equipment:boolean){
    if(!context)return
    master!.gain.setTargetAtTime(enabled ? .038:0,context.currentTime,.08)
    fan!.gain.setTargetAtTime(vent ? .42:0,context.currentTime,.15)
    pump!.gain.setTargetAtTime(equipment ? .16:0,context.currentTime,.14)
  }
  function click(door=false){
    if(!context)return
    const t=context.currentTime,osc=context.createOscillator(),gain=context.createGain()
    osc.type=door?'triangle':'sine'
    osc.frequency.setValueAtTime(door?310:880,t)
    osc.frequency.exponentialRampToValueAtTime(door?48:510,t+(door ? .39:.1))
    gain.gain.setValueAtTime(.5,t)
    gain.gain.exponentialRampToValueAtTime(.001,t+(door ? .52:.15))
    osc.connect(gain);gain.connect(master!)
    osc.start();osc.stop(t+.55)
  }
  return {start,mix,click,stop(){if(context)void context.suspend()}}
}
