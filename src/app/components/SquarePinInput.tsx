import React, { useRef, useState, useEffect } from "react";
import { Eye, EyeOff } from "lucide-react";

interface SquarePinInputProps {
  value: string;
  onChange: (val: string) => void;
  label?: string;
  id?: string;
  required?: boolean;
  error?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  rightElement?: React.ReactNode;
}

export default function SquarePinInput({
  value = "",
  onChange,
  label,
  id = "square-pin-input",
  required = false,
  error = false,
  autoFocus = false,
  disabled = false,
  rightElement,
}: SquarePinInputProps) {
  const [showDigits, setShowDigits] = useState(false);
  const inputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  // Convert current value string to 4-element array
  const digits = [value[0] || "", value[1] || "", value[2] || "", value[3] || ""];

  useEffect(() => {
    if (autoFocus && inputRefs[0].current) {
      inputRefs[0].current.focus();
    }
  }, [autoFocus]);

  const handleInputChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/\D/g, "");
    if (!rawVal) {
      // Cleared
      const newDigits = [...digits];
      newDigits[index] = "";
      onChange(newDigits.join(""));
      return;
    }

    // If user pasted multiple digits into one box
    if (rawVal.length > 1) {
      const pastedDigits = rawVal.slice(0, 4).split("");
      const newDigits = ["", "", "", ""];
      pastedDigits.forEach((d, i) => {
        newDigits[i] = d;
      });
      onChange(newDigits.join(""));
      const focusIndex = Math.min(pastedDigits.length, 3);
      inputRefs[focusIndex].current?.focus();
      return;
    }

    // Single digit input
    const newDigits = [...digits];
    newDigits[index] = rawVal[rawVal.length - 1];
    const nextVal = newDigits.join("");
    onChange(nextVal);

    // Auto advance focus to next box
    if (index < 3 && rawVal) {
      inputRefs[index + 1].current?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (!digits[index] && index > 0) {
        // Move to previous input and clear it
        inputRefs[index - 1].current?.focus();
        const newDigits = [...digits];
        newDigits[index - 1] = "";
        onChange(newDigits.join(""));
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs[index - 1].current?.focus();
    } else if (e.key === "ArrowRight" && index < 3) {
      inputRefs[index + 1].current?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    if (pastedData) {
      const newDigits = ["", "", "", ""];
      pastedData.split("").forEach((char, idx) => {
        newDigits[idx] = char;
      });
      onChange(newDigits.join(""));
      const nextFocus = Math.min(pastedData.length, 3);
      inputRefs[nextFocus].current?.focus();
    }
  };

  return (
    <div className="w-full">
      {label && (
        <div className="flex justify-between items-center mb-1.5">
          <label
            htmlFor={id}
            className="block text-xs font-bold text-neutral-600 uppercase tracking-wider"
          >
            {label} {required && <span className="text-red-500">*</span>}
          </label>
          {rightElement}
        </div>
      )}

      <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
        <div className="grid grid-cols-4 gap-2 sm:gap-3 flex-1 min-w-0">
          {[0, 1, 2, 3].map((idx) => {
            const hasDigit = Boolean(digits[idx]);
            return (
              <div key={idx} className="relative flex justify-center min-w-0">
                <input
                  ref={inputRefs[idx]}
                  id={idx === 0 ? id : `${id}-${idx}`}
                  type={showDigits ? "text" : "password"}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={1}
                  value={digits[idx]}
                  onChange={(e) => handleInputChange(idx, e)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  onPaste={handlePaste}
                  disabled={disabled}
                  autoComplete="off"
                  className={`w-full h-12 sm:h-14 aspect-square max-w-[3.5rem] text-center font-mono text-xl sm:text-2xl font-black rounded-xl sm:rounded-2xl border-2 transition-all outline-none ${
                    error
                      ? "border-red-400 bg-red-50/50 text-red-600 focus:ring-2 focus:ring-red-400"
                      : hasDigit
                        ? "border-[#F97316] bg-orange-50/30 text-neutral-800 shadow-xs ring-1 ring-[#F97316]/20"
                        : "border-neutral-200 bg-neutral-50/60 text-neutral-800 focus:border-[#F97316] focus:bg-white focus:ring-2 focus:ring-[#F97316]/20"
                  } disabled:opacity-50`}
                />
              </div>
            );
          })}
        </div>

        {/* Toggle Show/Hide PIN Button */}
        <button
          type="button"
          onClick={() => setShowDigits(!showDigits)}
          className="p-3 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 rounded-xl transition-all cursor-pointer shrink-0 border border-neutral-200"
          title={showDigits ? "Ocultar PIN" : "Mostrar PIN"}
        >
          {showDigits ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      </div>
    </div>
  );
}
