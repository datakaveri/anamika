import * as React from "react";
import { styled } from "@mui/system";
import { IconButton } from "@mui/material";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";

interface NumberInputProps {
	componentName: string;
	min?: number;
	max?: number;
	value: number;
	onChange?: (event: any, val: any) => void;
}

const NumberInput = React.forwardRef<HTMLDivElement, NumberInputProps>(
	({ componentName, min, max, value, onChange }, ref) => {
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

			// Only allow integers
			if (!/^-?\d+$/.test(newValue)) {
				return; // Invalid input, don't update
			}

			const numValue = parseInt(newValue, 10);
			if (!isNaN(numValue)) {
				// Apply min/max constraints
				let constrainedValue = numValue;
				if (min !== undefined && constrainedValue < min) {
					constrainedValue = min;
				}
				if (max !== undefined && constrainedValue > max) {
					constrainedValue = max;
				}

				setInputValue(String(constrainedValue));
				onChange?.(null, constrainedValue);
			}
		};

		const handleInputChange = (
			event: React.ChangeEvent<HTMLInputElement>,
		) => {
			const newValue = event.target.value;
			validateAndNotify(newValue);
		};

		const increment = () => {
			const currentValue = parseInt(inputValue, 10) || 0;
			const newValue = currentValue + 1;
			const constrainedValue =
				max !== undefined ? Math.min(newValue, max) : newValue;
			setInputValue(String(constrainedValue));
			onChange?.(null, constrainedValue);
		};

		const decrement = () => {
			const currentValue = parseInt(inputValue, 10) || 0;
			const newValue = currentValue - 1;
			const constrainedValue =
				min !== undefined ? Math.max(newValue, min) : newValue;
			setInputValue(String(constrainedValue));
			onChange?.(null, constrainedValue);
		};

		return (
			<StyledInputRoot ref={ref}>
				<StyledInputElement
					type="text"
					inputMode="numeric"
					value={inputValue}
					onChange={handleInputChange}
					placeholder="0"
				/>
				<StyledButtonContainer>
					<StyledButton onClick={increment}>
						▴
					</StyledButton>
					<StyledButton onClick={decrement}>
						▾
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
  font-family: 'IBM Plex Sans', sans-serif;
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
  font-family: system-ui, sans-serif;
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

  &:hover {
    background: ${blue[400]};
    color: ${grey[50]};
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

export default NumberInput;
