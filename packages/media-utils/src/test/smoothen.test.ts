import {expect, test} from 'bun:test';
import {smoothen} from '../fft/smoothing';

const expectCloseTo = (actual: number[], expected: number[]) => {
	expect(actual).toHaveLength(expected.length);
	for (const [index, expectedValue] of expected.entries()) {
		expect(actual[index]).toBeCloseTo(expectedValue, 2);
	}
};

test('smoothen() averages a single peak symmetrically over 3 passes', () => {
	const actual = smoothen([0, 0, 0, 0, 9, 0, 0, 0, 0]);

	expectCloseTo(actual, [0, 0.33, 1, 2, 2.33, 2, 1, 0.33, 0]);
	expect(actual.map((value) => Number(value.toFixed(2)))).not.toEqual([
		0, 0.33, 1.22, 2.11, 2.27, 1.61, 0.82, 0.35, 0,
	]);
});

test('smoothen() averages a flat block symmetrically over 3 passes', () => {
	const actual = smoothen([0, 0, 0, 0, 9, 9, 9, 0, 0, 0, 0, 0]);

	expectCloseTo(
		actual,
		[0, 0.33, 1.33, 3.33, 5.33, 6.33, 5.33, 3.33, 1.33, 0.33, 0, 0],
	);
	expect(actual.map((value) => Number(value.toFixed(2)))).not.toEqual([
		0, 0.33, 1.56, 3.67, 5.6, 6, 4.71, 2.81, 1.35, 0.59, 0.23, 0,
	]);
});
