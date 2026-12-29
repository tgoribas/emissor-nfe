import { ratear } from './ratear.util';

describe('ratear', () => {
  it.each([
    [10, [100, 50, 50], [5, 2.5, 2.5]],
    [10, [1, 1, 1], [3.33, 3.34, 3.33]],
    [0, [10, 20], [0, 0]],
    [5, [0, 0], [5, 0]],
  ])('divide %d por %j', (total, pesos, partes) => {
    expect(ratear(total, pesos)).toEqual(partes);
  });
});
