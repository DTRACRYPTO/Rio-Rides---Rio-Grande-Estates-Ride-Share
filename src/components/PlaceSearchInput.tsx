import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {MapPin, Navigation} from 'lucide-react';
import {VEGUITA_CENTER} from '../types';

export interface SelectedLocation {
  address: string;
  lat: number;
  lng: number;
}

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  value: SelectedLocation;
  onSelect: (loc: SelectedLocation) => void;
  presets?: Array<{label: string; address: string; lat: number; lng: number}>;
  allowUseMyLocation?: boolean;
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  label,
  placeholder,
  value,
  onSelect,
  presets = [],
  allowUseMyLocation = false,
}) => {
  const placesLib = useMapsLibrary('places');
  const [inputValue, setInputValue] = useState(value.address);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputValue(value.address);
  }, [value.address]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!placesLib || !open) return;
    const trimmed = inputValue.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(() => {
      const {AutocompleteSessionToken, AutocompleteSuggestion} = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }
      const request: google.maps.places.AutocompleteRequest = {
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        includedRegionCodes: ['us'],
        locationBias: {
          center: VEGUITA_CENTER,
          radius: 50000,
        },
      };

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          setSuggestions(res.suggestions ?? []);
        })
        .catch((err) => {
          const msg = String(err?.message || err || '');
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
        });
    }, 220);

    return () => clearTimeout(timer);
  }, [placesLib, inputValue, open]);

  const handleSelectPrediction = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['formattedAddress', 'displayName', 'location'],
        });
        const loc = place.location;
        if (loc) {
          const formatted =
            place.formattedAddress ||
            place.displayName ||
            suggestion.placePrediction.text.text;
          setInputValue(formatted);
          onSelect({
            address: formatted,
            lat: loc.lat(),
            lng: loc.lng(),
          });
        }
      } catch (err) {
        const msg = String((err as Error)?.message || err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      } finally {
        sessionTokenRef.current = null;
        setSuggestions([]);
        setOpen(false);
      }
    },
    [onSelect]
  );

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const labelText = `Live GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        setInputValue(labelText);
        onSelect({address: labelText, lat, lng});
        setOpen(false);
      },
      () => {
        setLocating(false);
      },
      {enableHighAccuracy: true, timeout: 8000}
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-medium text-zinc-600">{label}</label>
        {allowUseMyLocation && (
          <button
            type="button"
            onClick={handleUseCurrentGps}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0D7377] hover:text-[#09595C] transition-colors"
          >
            <Navigation className="w-3 h-3" />
            <span>{locating ? 'Locating...' : 'Use Live GPS'}</span>
          </button>
        )}
      </div>

      <div className="relative">
        <MapPin className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={inputValue}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-[#E5E0D8] bg-white pl-10 pr-4 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#0D7377] focus:ring-2 focus:ring-[#0D7377]/15 transition"
        />
      </div>

      {presets.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setInputValue(preset.address);
                onSelect({address: preset.address, lat: preset.lat, lng: preset.lng});
                setOpen(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#F3F1EC] hover:bg-[#E8E4DB] text-xs text-zinc-700 font-medium transition-colors whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {open && suggestions.length > 0 && (
        <ul className="absolute z-30 mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-white shadow-lg overflow-hidden max-h-60 overflow-y-auto">
          {suggestions.map((suggestion, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => void handleSelectPrediction(suggestion)}
                className="w-full text-left px-3.5 py-2.5 text-sm text-zinc-800 hover:bg-[#F3F1EC] border-b border-zinc-100 last:border-b-0 flex items-start gap-2.5 transition-colors"
              >
                <MapPin className="w-4 h-4 text-[#0D7377] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{suggestion.placePrediction?.text.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
