import * as React from "react";
import { styled } from "@mui/system";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";

interface DecimalNumberInputProps {
	componentName?: string;
	min?: number;
	max?: number;
	step?: number;
	value: number | string;
	onChange?: (event: any, val: number | null) => void;
	decimalPlaces?: number;
	disabled?: boolean;
}

const DecimalNumberInput = React.forwardRef<
	HTMLDivElement,
	DecimalNumberInputProps
>(
	(
		{
			min = 0,
			max,
			step = 0.1,
			value,
			onChange,
			decimalPlaces = 1,
			disabled = false,
		},
		ref,
	) => {
		const [inputValue, setInputValue] = React.useState<string>(
			value !== undefined && value !== null ? String(value) : "",
		);

		// Update input value when prop value changes
		React.useEffect(() => {
			if (value !== undefined && value !== null) {
				setInputValue(String(value));
			}
		}, [value]);

		const validateAndNotify = (newValue: string) => {
			// Allow empty string
			if (newValue === "") {
				setInputValue("");
				onChange?.(null, null);
				return;
			}

			// Prevent multiple decimal points
			const decimalCount = (newValue.match(/\./g) || []).length;
			if (decimalCount > 1) {
				return; // Don't update if multiple decimal points
			}

			// Allow decimal point and numbers
			if (!/^-?\d*\.?\d*$/.test(newValue)) {
				return; // Invalid input, don't update
			}

			// Don't notify onChange while typing partial numbers (ending with .)
			if (newValue.endsWith(".")) {
				setInputValue(newValue);
				return;
			}

			const numValue = parseFloat(newValue);
			if (!isNaN(numValue)) {
				// Apply min/max constraints
				let constrainedValue = numValue;
				if (min !== undefined && constrainedValue < min) {
					constrainedValue = min;
					// If value was constrained, format it
					const formattedValue = Number(constrainedValue.toFixed(decimalPlaces));
					setInputValue(String(formattedValue));
					onChange?.(null, formattedValue);
					return;
				}
				if (max !== undefined && constrainedValue > max) {
					constrainedValue = max;
					// If value was constrained, format it
					const formattedValue = Number(constrainedValue.toFixed(decimalPlaces));
					setInputValue(String(formattedValue));
					onChange?.(null, formattedValue);
					return;
				}

				// If input contains a decimal point, preserve the string representation
				if (newValue.includes(".")) {
					setInputValue(newValue); // Preserve user's input string
					const formattedValue = Number(numValue.toFixed(decimalPlaces));
					onChange?.(null, formattedValue);
				} else {
					// For integer values, format normally
					const formattedValue = Number(constrainedValue.toFixed(decimalPlaces));
					setInputValue(String(constrainedValue));
					onChange?.(null, formattedValue);
				}
			}
		};

		const handleInputChange = (
			event: React.ChangeEvent<HTMLInputElement>,
		) => {
			const newValue = event.target.value;
			validateAndNotify(newValue);
		};

		const handleBlur = () => {
			// On blur, format the value properly
			if (inputValue && !inputValue.endsWith(".")) {
				const numValue = parseFloat(inputValue);
				if (!isNaN(numValue)) {
					const formattedValue = numValue.toFixed(decimalPlaces);
					setInputValue(formattedValue);
				}
			}
		};

		const increment = () => {
			const currentValue = parseFloat(inputValue) || 0;
			const newValue = currentValue + step;
			const constrainedValue =
				max !== undefined ? Math.min(newValue, max) : newValue;
			const finalValue = Number(constrainedValue.toFixed(decimalPlaces));
			setInputValue(String(finalValue));
			onChange?.(null, finalValue);
		};

		const decrement = () => {
			const currentValue = parseFloat(inputValue) || 0;
			const newValue = currentValue - step;
			const constrainedValue = Math.max(newValue, min);
			const finalValue = Number(constrainedValue.toFixed(decimalPlaces));
			setInputValue(String(finalValue));
			onChange?.(null, finalValue);
		};

		return (
			<StyledInputRoot ref={ref}>
				<StyledInputElement
					type="text"
					inputMode="decimal"
					value={inputValue}
					onChange={handleInputChange}
					onBlur={handleBlur}
					disabled={disabled}
				/>
				<StyledButtonContainer>
					<StyledButton onClick={increment} disabled={disabled}>
						<KeyboardArrowUpIcon fontSize="small" />
					</StyledButton>
					<StyledButton onClick={decrement} disabled={disabled}>
						<KeyboardArrowDownIcon fontSize="small" />
					</StyledButton>
				</StyledButtonContainer>
			</StyledInputRoot>
		);
	},
);

const blue = {
	100: "#DAECFF",
	200: "#80BFFF",
	400: "#3399FF",
	500: "#007FFF",
	600: "#0072E5",
};

const grey = {
	50: "#F3F6F9",
	100: "#E5EAF2",
	200: "#DAE2ED",
	300: "#C7D0DD",
	400: "#B0B8C4",
	500: "#9DA8B7",
	600: "#6B7A90",
	700: "#434D5B",
	800: "#303740",
	900: "#1C2025",
};

const StyledInputRoot = styled("div")(
	({ theme }) => `
  font-family: 'Epilogue', 'DM Sans', 'Segoe UI', sans-serif;
  font-weight: 400;
  border-radius: 8px;
  color: ${theme.palette.mode === "dark" ? grey[300] : grey[900]};
  background: ${theme.palette.mode === "dark" ? grey[900] : "#fff"};
  border: 1px solid ${theme.palette.mode === "dark" ? grey[700] : grey[200]};
  box-shadow: 0px 2px 2px ${
		theme.palette.mode === "dark" ? grey[900] : grey[50]
  };
  display: flex;
  align-items: stretch;
  overflow: hidden;
  padding: 4px;
  width: 99%;

  &:hover {
    border-color: ${blue[400]};
  }

  &:focus-within {
    border-color: ${blue[400]};
    box-shadow: 0 0 0 3px ${
		theme.palette.mode === "dark" ? blue[600] : blue[200]
	};
  }
`,
);

const StyledInputElement = styled("input")(
	({ theme }) => `
  font-size: 0.875rem;
  font-family: inherit;
  font-weight: 400;
  line-height: 1.5;
  flex: 1;
  color: ${theme.palette.mode === "dark" ? grey[300] : grey[900]};
  background: inherit;
  border: none;
  border-radius: inherit;
  padding: 8px 12px;
  outline: 0;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`,
);

const StyledButtonContainer = styled("div")`
	display: flex;
	flex-direction: column;
	width: 24px;
`;

const StyledButton = styled("button")(
	({ theme }) => `
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
  appearance: none;
  padding: 0;
  font-family: 'Epilogue', 'DM Sans', 'Segoe UI', sans-serif;
  font-size: 0.75rem;
  line-height: 1;
  box-sizing: border-box;
  background: ${theme.palette.mode === "dark" ? grey[900] : grey[50]};
  border: 1px solid ${theme.palette.mode === "dark" ? grey[800] : grey[200]};
  color: ${theme.palette.mode === "dark" ? grey[300] : grey[900]};
  transition-property: all;
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
  transition-duration: 120ms;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${blue[400]};
    color: ${grey[50]};
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  &:first-of-type {
    border-bottom: none;
    border-top-right-radius: 4px;
  }

  &:last-of-type {
    border-bottom-right-radius: 4px;
  }
`,
);

export default DecimalNumberInput;
