// The seven mechanical stops repeat for each half of the combined arm.
// This small table is also available to the save reader before loading the rig.
export const angleLimits=[175,150,155,160,155,150,175].map(deg=>deg*(Math.PI/180))
export const socketIds=['airlock','outside','service','reserve','return'] as const
