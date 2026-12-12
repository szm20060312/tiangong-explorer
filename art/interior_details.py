"""Original, illustrative cabin fittings. Blender coordinates: X across, Y forward, Z up."""
from math import cos, sin, tau, pi
from collections import defaultdict
import bpy
from mathutils import Vector, Matrix

def furnish(name, start, length, mats):
    batches = defaultdict(lambda: ([], []))
    motion = ''

    # Assemble repeated small parts without one Blender object per fastener.
    def emit(mat, points, faces):
        verts, polys = batches[mat,motion]
        offset = len(verts)
        verts.extend(points)
        polys.extend(tuple(offset+i for i in f) for f in faces)

    def box(mat, p, size, tilt=0):
        rot = Matrix.Rotation(tilt,3,'Y')
        points = [Vector(p)+rot@Vector((x*size[0]/2,y*size[1]/2,z*size[2]/2))
                  for z in [-1,1] for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        emit(mat, points, [(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,4+(i+1)%4,i+4) for i in range(4)])

    def rod(mat, p, q, r, n=10):
        axis = (Vector(q)-Vector(p)).normalized()
        a = axis.orthogonal().normalized()*r
        b = axis.cross(a)
        emit(mat, [Vector(c)+cos(tau*i/n)*a+sin(tau*i/n)*b for c in (p,q) for i in range(n)],
             [tuple(reversed(range(n))),tuple(range(n,2*n))]+
             [(i,(i+1)%n,n+(i+1)%n,i+n) for i in range(n)])

    def line(mat, points, r=.012):
        for a,b in zip(points,points[1:]):
            rod(mat,a,b,r,8)

    def panel(side, s, kind):
        nonlocal motion
        def face(mat, x, v, z, w, h, d=.012):
            box(mat,(side*x,s+v,z),(d,w,h))
        def pin(mat, x, v, z, r, d=.012):
            rod(mat,(side*x,s+v,z),(side*(x-d),s+v,z),r)
        # Individual removable trays with recessed pull plates, seam gaskets
        # and keyed latches, aligned to the original case front at x=1.36.
        for z in [-.84,-.54,-.22]:
            face('silver',1.332,0,z,.99,.235)
            face('panel',1.317,0,z,.965,.213,.02)
            face('edge',1.303,.03,z,.32,.084)
            face('dark',1.294,.03,z,.295,.063)
            face('silver',1.278,.03,z+.013,.275,.027,.028)
            for v in [-.433,.433]:
                pin('edge',1.30,v,z,.033)
                face('ivory',1.281,v,z,.043,.009)
            face('blue',1.302,-.28,z,.15,.045)
            for k in range(4):
                face('panel',1.294,-.33+k*.025,z,.013,.021)
        for v in [-.56,.56]:
            for h in [-.7,.69]:
                face('silver',1.29,v,h,.098,.052,.11)
                pin('dark',1.235,v,h,.012)
            for h in [-.48,.48]:
                pin('ivory',1.254,v,h,.009)
        for v in [-.495,.495]:
            for h in [-.95,-.66,-.34,.015,.745,.95]:
                pin('edge',1.35,v,h,.011)
        for i in range(13):
            face('edge',1.34,-.445+i*.026,.101,.014,.095)
        for i in range(6):
            pin('dark',1.344,.066+i*.073,.105,.03,.025)
            pin('amber' if i==0 else 'silver',1.319,.066+i*.073,.105,.017)
        if kind in ('console','work','medical','exercise'):
            face('display',1.311,-.18,.48,.54,.296,.009)
            for i in range(5):
                face('cyan',1.303,-.37,.57-i*.046,.102,.007)
                face('blue',1.303,-.17,.57-i*.046,.22,.004)
            for k in range(22):
                face('cyan',1.298,-.27+k*.015,.43+.06*sin(k*.7)+.032*cos(k*1.6),.009,.022)
            face('amber',1.30,.041,.578,.041,.014)
            for i in range(4):
                v=.21+i*.075
                pin('silver',1.335,v,.36,.031,.044)
                pin('dark',1.291,v,.36,.021)
                face('ivory',1.276,v,.372,.004,.016)
            face('edge',1.34,.325,.61,.33,.073)
            for i in range(6):
                face('lamp',1.326,.202+i*.049,.61,.029,.032)
        if kind=='samples':
            motion='sample'
            for j in range(3):
                v=-.27+j*.27
                face('edge',1.244,v,.405,.21,.235,.015)
                for k in range(4):
                    for h in range(4):
                        pin('signal' if (h+k+j)%3 else 'amber',1.226,v-.067+k*.045,.33+h*.048,.016)
        motion=''
        if kind=='glove':
            face('display',1.285,0,.46,.97,.48,.024)
            for k in [-1,1]:
                for j in range(6):
                    pin('silver' if j%2 else 'liner',1.268-.017*j,k*.23,.302-.008*j,.117-.003*j,.017)
                pin('dark',1.169,k*.23,.258,.084,.008)
                for i in range(10):
                    a=tau*i/10
                    pin('silver',1.258,k*.23+.15*cos(a),.31+.15*sin(a),.012)
        if kind in ['furnace','spinner']:
            pin('edge',1.317,0,.416,.276,.071)
            pin('silver',1.246,0,.416,.248,.015)
            pin('display',1.231,0,.416,.211,.012)
            for i in range(12):
                a=tau*i/12
                pin('edge',1.227,.23*cos(a),.416+.23*sin(a),.011)
                if kind=='spinner':pin('cyan',1.217,.155*cos(a),.416+.155*sin(a),.029)
            if kind=='furnace':
                for i in range(5):
                    face('amber',1.218,0,.34+.04*i,.183,.008)
            else:pin('silver',1.219,0,.416,.068,.04)
        if kind=='materials':
            for i in range(4):
                v=-.3+.18*i
                for z in [.245,.572]:
                    rod('silver',(-1.27,s+v,z),(-1.27,s+v,z+.04),.057)
                face('signal',1.216,v,.36,.061,.04)
        if kind=='medical':
            for k in range(3):
                v=-.33+.32*k
                face('ivory',1.135,v,-.36,.14,.078)
                face('rust',1.126,v,-.36,.055,.018)
                face('rust',1.126,v,-.36,.018,.055)
                face('dark',1.155,v,-.255,.216,.01)
        if kind=='work':
            for j in range(4):
                for k in range(12):
                    box('dark',(1.04+j*.038,s-.2475+.045*k,.069),(.032,.039,.012))
            line('edge',[(1.06,s+.30,.015),(1.04,s+.41,-.15),(1.12,s+.48,-.39),(1.30,s+.48,-.43)],.016)
            face('silver',1.292,-.18,.274,.65,.05)
        if kind=='kitchen':
            for v in [-.25,.25]:face('silver',1.137,v,.31,.031,.31,.025)
            face('edge',1.118,0,.21,.52,.043,.04)
            for v in [-.38,.38]:
                pin('silver',1.31,v,.29,.051,.084)
                pin('amber',1.226,v,.29,.028)
            for v in [-.43,-.22]:
                rod('silver',(-1.047,s+v,-.152),(-1.047,s+v,.031),.067,20)
                rod('blue',(-1.047,s+v,.031),(-1.047,s+v,.048),.07,20)
        if kind=='exercise':
            motion='pedal'
            for y in [-1,1]:
                line('blue',[(-1.11,s+y*.21-.063,-.2+y*.12),(-1.12,s+y*.21-.064,-.09+y*.12),
                     (-1.12,s+y*.21+.064,-.09+y*.12),(-1.11,s+y*.21+.064,-.2+y*.12)],.014)
            pin('silver',1.148,0,-.2,.083,.068)
            motion=''

    # Radiused pressure lining along the ceiling and deck edges.
    for sign in [-1,1]:
        for up in [-1,1]:
            for k in range(8):
                a=(k+.5)*pi/16
                box('ivory' if k%4 else 'liner',
                    (sign*(1.25+.37*sin(a)),(start+length)/2,up*(1.02+.37*cos(a))),
                    (.075,length-start,.028),sign*up*a)
        for i in range(int(start)+1,int(length)):
            s=i+.3
            if s+.38>length:continue
            box('liner',(sign*.75,s,-1.394),(.97,.43,.018))
            box('panel',(sign*.75,s,-1.38),(.94,.40,.012))
            for v in [-.28,.28]:
                box('edge',(sign*.75+v,s,-1.37),(.174,.047,.012))
            box('silver',(sign*.43,s,1.375),(.06,.94,.075))
            for h in [.91,.975,1.04]:
                box('edge',(sign*h,s,1.38),(.024,.56,.044))
            for z in [-1.22,1.21]:
                x=sign*1.188
                line('blue',[(x+sign*.15,s-.28,z),(x,s-.28,z),(x,s+.29,z),(x+sign*.15,s+.29,z)],.021)
                for v in [-.28,.29]:
                    box('silver',(sign*1.275,s+v,z),(.074,.076,.066))
            if i%3==0:
                for n in range(7):
                    box('silver',(sign*.59,s+(n-3)*.049,1.36),(.148,.028,.05))
        for n in range(3):
            z=1.263+n*.044
            rod(['dark','silver','blue'][n],(sign*1.092,start+.02,z),(sign*1.092,length-.06,z),.017)
        for i in range(1,int(length)):
            box('edge',(sign*1.092,i,1.30),(.065,.055,.177))
    if name=='Tianhe':
        for side,s,kind in [(1,3.8,'work'),(1,1.75,'medical'),(-1,7.85,'exercise'),(-1,9.6,'kitchen'),
                            (1,6.8,'console'),(1,9.3,'console')]:
            panel(side,s,kind)
        for s in [6]:
            motion='curtain'
            # Padded fabric folds and individual tie-downs.
            for k in range(9):
                v=s-.72+k*.18
                box('cloth',(-1.218,v,.0),(.047,.172,1.71))
                for j in range(10):box('ivory',(-1.191,v-.066,-.76+j*.165),(.006,.008,.075))
            for h in [-.67,.67]:
                box('blue',(-1.18,s,h),(.022,1.61,.051))
                box('silver',(-1.158,s-.32,h),(.027,.124,.073))
            motion=''
            rod('ivory',(-1.183,s+.19,.22),(-1.146,s+.19,.22),.242,40)
            rod('display',(-1.145,s+.19,.22),(-1.134,s+.19,.22),.195,40)
        for h in [-.84,-.75,-.66,-.57]:
            box('edge',(-1.294,1.55,h),(.04,.82,.031))
        for y in [1.02,2.08]:
            box('silver',(-1.293,y,0),(.026,.043,1.88))
            for z in [-.78,-.38,.0,.38,.78]:
                rod('edge',(-1.27,y,z),(-1.252,y,z),.013)
        for j in range(6):
            box('edge',(-1.287,1.72,-.085+j*.02),(.02,.23,.012))
        box('dark',(-1.282,1.72,.12),(.028,.32,.13))
        for j in range(3):
            rod('signal' if j==0 else 'liner',(-1.262,1.62+j*.10,.12),(-1.247,1.62+j*.10,.12),.028)
        line('blue',[(-1.31,1.16,-.21),(-1.2,1.16,-.21),(-1.2,1.16,.26),(-1.31,1.16,.26)],.027)
        for sign in [-1,1]:
            for i in [11.2,12.03,12.86]:
                box('liner',(sign*1.51,i,0),(.224,.77,1.95))
                for j in range(3):
                    box('cloth',(sign*1.33,i,-.6+.60*j),(.254,.65,.52))
                    for v in [-.21,.21]:box('blue',(sign*1.19,i+v,-.6+.60*j),(.024,.033,.52))
    else:
        for sign in [-1,1]:
            for j,s in enumerate([2.1,4.2,6.3,8.4]):
                kind='console'
                if name=='Wentian':
                    if j%2==0:kind='samples'
                    if sign>0 and j==1:kind='glove'
                    if sign>0 and j==3:kind='spinner'
                if name=='Mengtian':
                    if sign>0 and j==1:kind='furnace'
                    if sign<0 and j==2:kind='materials'
                panel(sign,s,kind)
                v=s+.95
                for k in range(3):
                    x=sign*(1.42+.048*k)
                    line(['blue','ivory','edge'][k],[(sign*1.61,v-.17,-1.17),(x,v,-.94),
                        (x,v,.72),(sign*1.61,v+.12,1.09)],.022)
                for z in [-.76,-.42,.38,.67]:
                    box('silver',(sign*1.46,v,z),(.22,.086,.067))
        for j in range(20):
            a=tau*j/20
            rod('silver',(.79*cos(a),length-.102,.79*sin(a)),(.79*cos(a),length-.213,.79*sin(a)),.038)
        rod('edge',(0,length-.045,0),(0,length-.084,0),.731,48)
        rod('panel',(0,length-.085,0),(0,length-.131,0),.689,48)
        for j in range(6):
            a=tau*j/6
            rod('blue',(0,length-.2,0),(.46*cos(a),length-.2,.46*sin(a)),.03)
        rod('silver',(0,length-.15,0),(0,length-.26,0),.13,24)
        if name=='Wentian':
            for s in [9.5,10.5,11.5]:
                motion='curtain'+str(int(s))
                for j in range(5):
                    box('cloth',(-1.375,s-.33+.165*j,-.293),(.076,.158,.94))
                for z in [-.62,.76]:
                    box('blue',(-1.325,s,z),(.04,.78,.04))
            motion=''
            for k in range(8):box('edge',(1.475,10.4,-.64+k*.042),(.044,.85,.022))
            line('blue',[(1.47,9.91,-.2),(1.28,9.91,-.2),(1.28,9.91,.25),(1.47,9.91,.25)],.028)
            for side in [-1,1]:
                for j in range(6):
                    a=pi*(j+.5)/6
                    rod('silver',(side*1.175*sin(a),12.29,1.175*cos(a)),
                        (side*1.175*sin(a),12.39,1.175*cos(a)),.046)
                for k in range(5):
                    box('edge',(side*1.48,12.99,.62-.29*k),(.16,.55,.045))
        else:
            for s in [11,12.4]:
                for sign in [-1,1]:
                    motion='platform'
                    for k in range(6):
                        rod('silver',(sign*.532,s-.35+k*.14,-1.113),(sign*.532,s-.35+k*.14,-.927),.033)
                    box('blue',(sign*.31,s,-1.021),(.065,.83,.045))
                    motion=''
                    box('silver',(sign*1.54,s,0),(.115,1.11,1.57))
                    for h in range(8):
                        box('edge',(sign*1.471,s,-.53+h*.15),(.046,.94,.047))
            for x in [-.57,.57]:
                box('silver',(x,11.5,-1.23),(.064,4.42,.095))

    for (mat,action),(verts,faces) in batches.items():
        geo=bpy.data.meshes.new(name+'_'+mat+'_detail')
        geo.from_pydata(verts,[],faces)
        geo.update()
        if mat=='cloth':
            uv=geo.uv_layers.new(name='Weave')
            for loop in geo.loops:
                co=geo.vertices[loop.vertex_index].co
                uv.data[loop.index].uv=(co.y*3.5,co.z*3.5)
        obj=bpy.data.objects.new(geo.name,geo)
        if action:obj['actuator']=action
        bpy.context.collection.objects.link(obj)
        geo.materials.append(mats[mat])
