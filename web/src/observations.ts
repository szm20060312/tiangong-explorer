import type { ModuleId } from './layout'

type Point = [number,number,number]
type Observation = {name:string; position:Point; target:Point; note:string; source:string}
const structural='https://www.cnsa.gov.cn/n6758823/n6758838/c10087703/content.html'
const wentian='https://www.cmse.gov.cn/xwzx/202210/t20221014_51036.html'
const mengtian='https://www.cmse.gov.cn/xwzx/202309/t20230921_54347.html'
export const observations:Record<ModuleId,Observation[]>={
  Tianhe:[
    {name:'节点舱与侧向通道',position:[0,0,-12.7],target:[1.45,0,-14.4],note:'根据公开构型安排舱段通路，门框和端口尺寸为教学近似。',source:structural},
    {name:'独立睡眠区',position:[.25,0,-3.1],target:[-1.46,0,-3.6],note:'参考中国国家博物馆展出的模拟舱睡眠区，自建舱位与隔帘。',source:'https://commons.wikimedia.org/wiki/File:Tianhe_core_module_mockup_interior_at_NMC_04.jpg'},
    {name:'太空厨房',position:[.3,.05,-8.7],target:[-1.45,0,-9.6],note:'参考展馆模拟舱的厨房功能，台面、收纳和把手为示意。',source:'https://commons.wikimedia.org/wiki/File:Tianhe_core_module_interior_at_NMC_03.jpg'},
  ],
  Wentian:[
    {name:'工作区',position:[0,.02,-.95],target:[0,0,-8],note:'参考 2022 年第三次太空授课公开展示的工作区。机柜外形和间距为教学还原。',source:wentian},
    {name:'生命科学实验柜',position:[.30,0,-1.8],target:[-1.45,.4,-2.15],note:'观察窗内的托盘用来说明生物实验功能，内部结构为示意。',source:wentian},
  ],
  Mengtian:[
    {name:'实验工作区',position:[0,.05,-1.0],target:[.7,0,-7],note:'功能参考 2023 年第四次太空授课。柜体和面板按教学场景制作。',source:mengtian},
    {name:'货物转移方向',position:[0,.35,-9.2],target:[0,-1.1,-11.3],note:'平行导轨示意从工作区向货物气闸方向转移载荷。',source:'https://www.cmse.gov.cn/xwzx/202211/t20221107_51364.html'},
  ],
}
