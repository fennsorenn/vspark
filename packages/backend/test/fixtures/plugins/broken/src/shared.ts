export default function shared(sdk: any) {
  return { stepTypes: [sdk.actions.sinkStep('broken_x', { nodeKind: 'broken_x' })] };
}
