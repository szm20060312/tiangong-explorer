import type { CabinId as ModuleId } from './layout'

type Point = [number,number,number]
type Observation = {evidence:'公开资料还原'|'模拟舱参考'|'推测设计';name:string; position:Point; target:Point; note:string; source:string}
const structural='https://www.cnsa.gov.cn/n6758823/n6758838/c10087703/content.html'
const wentian='https://www.cmse.gov.cn/xwzx/202210/t20221014_51036.html'
const mengtian='https://www.cmse.gov.cn/xwzx/202309/t20230921_54347.html'
const living='https://www.cmse.gov.cn/fxrw/kjzthhxcrw/mtjj/202105/t20210506_47803.html'
const labNotes='https://statistics.cmse.gov.cn/xwzx/202405/t20240521_55507.html'
const airlock='https://www.cmse.gov.cn/xwzx/202207/t20220729_50472.html'
export const observations:Record<ModuleId,Observation[]>={
  Tianhe:[
    {evidence:'推测设计',name:'工作台',position:[-.15,.15,-3.5],target:[1.24,.05,-3.8],note:'工作区功能参照公开介绍，显示器、操作键和台面为教学布局。',source:living},
    {evidence:'推测设计',name:'运动锻炼区',position:[.17,-.05,-7.3],target:[-1.12,-.2,-7.85],note:'公开资料列有太空自行车和抗阻器材，此处用曲柄、脚踏固定带表现自行车锻炼。',source:living},
    {evidence:'推测设计',name:'卫生区入口',position:[.3,.06,-2.3],target:[-1.38,0,-1.55],note:'隔舱门示意独立卫生空间，门后私密设施保留为资料缺口。',source:living},
    {evidence:'推测设计',name:'医监医保区',position:[-.25,.07,-2.35],target:[1.23,-.18,-1.75],note:'储物软包与面板表示医监医保区域，器材型号及精确位置未核实。',source:living},
    {evidence:'公开资料还原',name:'节点舱与侧向通道',position:[0,0,-12.7],target:[1.45,0,-14.4],note:'根据公开构型安排舱段通路，门框和端口尺寸为教学近似。',source:structural},
    {evidence:'模拟舱参考',name:'独立睡眠区',position:[.25,0,-3.1],target:[-1.46,0,-3.6],note:'参照国博模拟舱中的浅色内衬、圆窗和蓝色寝具。相邻舱位的隔帘与固定带为推测设计。',source:'https://commons.wikimedia.org/wiki/File:Tianhe_core_module_mockup_interior_at_NMC_04.jpg'},
    {evidence:'模拟舱参考',name:'太空厨房',position:[.3,.05,-9.64],target:[-1.39,0,-10.03],note:'参照国博模拟舱的食品软包、蓝色提带和水箱观察窗。台面、加热箱与分格为推测设计。',source:'https://commons.wikimedia.org/wiki/File:Tianhe_core_module_interior_at_NMC_03.jpg'},
    {evidence:'推测设计',name:'工作台近看',position:[.53,.27,-3.57],target:[1.26,.28,-3.77],note:'键盘、支架、指示灯和屏幕内容均为教学建模，屏幕不显示真实遥测数据。',source:living},
    {evidence:'推测设计',name:'节点舱门近看',position:[-.55,.09,-14.66],target:[-1.67,0,-14.62],note:'观察门框、手轮和双侧门联动。门盖的尺寸与开合轨迹为示意。',source:structural},
  ],
  Wentian:[
    {evidence:'推测设计',name:'科学手套箱',position:[-.1,.16,-3.7],target:[1.24,.32,-4.2],note:'依据公开机柜种类设计双手套操作口。窗口、尺寸与控制布局为示意。',source:labNotes},
    {evidence:'推测设计',name:'生物技术与变重力机柜',position:[.10,.1,-7.2],target:[1.29,.35,-8.4],note:'问天配置生物技术、变重力科学等实验柜，设备内部和柜位采用教学布置。',source:labNotes},
    {evidence:'公开资料还原',name:'生活与睡眠区',position:[.25,.15,-9.3],target:[-1.38,.26,-10.5],note:'三处睡眠舱位和卫生区依据公开资料，窗框和隔帘为自建模型。',source:airlock},
    {evidence:'推测设计',name:'气闸过渡区',position:[0,.03,-11.9],target:[0,.05,-13.6],note:'由工作区望向气闸端。舱盖与扶手为示意，可见区域以外的设备位置未核实。',source:airlock},
    {evidence:'公开资料还原',name:'工作区',position:[0,.02,-.95],target:[0,0,-8],note:'参考 2022 年第三次太空授课公开展示的工作区。机柜外形和间距为教学还原。',source:wentian},
    {evidence:'推测设计',name:'生命科学实验柜',position:[.30,0,-1.8],target:[-1.45,.4,-2.15],note:'观察窗内的托盘用来说明生物实验功能，内部结构为示意。',source:wentian},
    {evidence:'推测设计',name:'手套操作口近看',position:[.52,.35,-4.12],target:[1.23,.32,-4.2],note:'双操作口、连接环及波纹袖套表示隔离操作方式，材料与尺度未经测量。',source:labNotes},
    {evidence:'推测设计',name:'样品架近看',position:[-.53,.46,-2.04],target:[-1.31,.43,-2.1],note:'彩色小格表示样品位置，分格方式由本项目设计。',source:wentian},
  ],
  Mengtian:[
    {evidence:'推测设计',name:'流体与燃烧科学柜',position:[-.16,.12,-3.55],target:[1.28,.34,-4.2],note:'参照公开学科方向制作观察窗与状态面板。内部器件、管路和尺寸为资料缺口。',source:labNotes},
    {evidence:'推测设计',name:'材料科学柜',position:[.2,.05,-5.7],target:[-1.28,.44,-6.3],note:'金属样品筒示意材料科学实验柜的观察对象，柜位为教学布置。',source:labNotes},
    {evidence:'推测设计',name:'货物气闸与载荷转移',position:[0,.22,-10.15],target:[0,-.5,-13.6],note:'从工作区观察货物转移平台、约束座和气闸端面，平台行程和外部载荷位置未核实。',source:'https://www.cmse.gov.cn/xwzx/202211/t20221107_51364.html'},
    {evidence:'公开资料还原',name:'实验工作区',position:[0,.05,-1.0],target:[.7,0,-7],note:'功能参考 2023 年第四次太空授课。柜体和面板按教学场景制作。',source:mengtian},
    {evidence:'公开资料还原',name:'货物转移方向',position:[0,.35,-9.2],target:[0,-1.1,-11.3],note:'平行导轨示意从工作区向货物气闸方向转移载荷。',source:'https://www.cmse.gov.cn/xwzx/202211/t20221107_51364.html'},
    {evidence:'推测设计',name:'材料样品筒近看',position:[-.5,.42,-6.09],target:[-1.28,.41,-6.3],note:'样品筒和固定环用于辨识柜体用途，内部结构与样品颜色为示意。',source:labNotes},
    {evidence:'推测设计',name:'承载平台近看',position:[.16,-.05,-10.54],target:[.09,-1.1,-11.1],note:'观察平台、导轨和两侧固定件，约束机构按教学场景设计。',source:'https://www.cmse.gov.cn/xwzx/202211/t20221107_51364.html'},
  ],
}
