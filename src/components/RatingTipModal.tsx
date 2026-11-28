import React, {useState} from 'react';
import {DollarSign, Star, X} from 'lucide-react';
import {RideRecord} from '../types';

interface RatingTipModalProps {
  ride: RideRecord;
  onClose: () => void;
  onSubmitRating: (payload: {
    stars: number;
    tags: string[];
    comment: string;
    extraTipAmount: number;
  }) => Promise<void>;
}

const RATING_TAGS = [
  'Punctual Pickup',
  'Smooth Desert Driving',
  'Clean Shuttle',
  'Friendly Local Driver',
  'Safe Delivery',
];

export const RatingTipModal: React.FC<RatingTipModalProps> = ({
  ride,
  onClose,
  onSubmitRating,
}) => {
  const [stars, setStars] = useState(5);
  const [selectedTags, setSelectedTags] = useState<string[]>(['Punctual Pickup']);
  const [comment, setComment] = useState('');
  const [extraTip, setExtraTip] = useState<number>(5);
  const [submitting, setSubmitting] = useState(false);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmitRating({
        stars,
        tags: selectedTags,
        comment: comment.trim(),
        extraTipAmount: Math.max(0, extraTip),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white border border-[#E5E0D8] rounded-2xl p-6 shadow-xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-zinc-900">
              Rate {ride.driverName || 'Your Driver'}
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Trip to {ride.dropoffAddress.split(',')[0]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
            aria-label="Close rating modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive 5-Star Selector */}
        <div className="flex items-center justify-center gap-2 py-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setStars(value)}
              className="p-1.5 rounded-xl hover:bg-[#F3F1EC] transition-transform active:scale-95"
              aria-label={`Rate ${value} stars`}
            >
              <Star
                className={`w-8 h-8 ${
                  value <= stars ? 'fill-amber-500 text-amber-500' : 'text-zinc-300'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Highlight Tags */}
        <div className="flex flex-wrap gap-2">
          {RATING_TAGS.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-[#0D7377] text-white border-[#0D7377]'
                    : 'bg-[#FAF9F6] text-zinc-700 border-[#E5E0D8] hover:bg-[#F3F1EC]'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>

        {/* Additional Driver Tip */}
        <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-800">Add Extra Driver Tip</span>
            <span className="font-mono text-zinc-500">
              Already tipped: ${ride.tipAmount.toFixed(2)}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[0, 5, 10, 20].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setExtraTip(amt)}
                className={`py-2 rounded-lg text-xs font-mono font-semibold border ${
                  extraTip === amt
                    ? 'bg-[#C25E28] text-white border-[#C25E28]'
                    : 'bg-white text-zinc-800 border-[#E5E0D8]'
                }`}
              >
                +${amt}
              </button>
            ))}
          </div>
          <div className="relative">
            <DollarSign className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="number"
              min="0"
              max="500"
              value={extraTip}
              onChange={(e) => setExtraTip(Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-[#E5E0D8] bg-white pl-8 pr-3 py-1.5 text-xs font-mono text-zinc-900"
            />
          </div>
        </div>

        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={400}
          rows={2}
          placeholder="Optional note for your driver..."
          className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#0D7377]"
        />

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-[#0D7377] hover:bg-[#09595C] text-white text-sm font-semibold transition-colors"
        >
          {submitting ? 'Submitting Review...' : 'Submit Rating & Tip'}
        </button>
      </form>
    </div>
  );
};
