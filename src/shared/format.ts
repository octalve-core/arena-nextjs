/** 1234567 -> "1,234,567". Pure; used for both API responses and the UI. */
export const numberWithCommas = (
	value: number | string,
	separator = ","
): string => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, separator);
