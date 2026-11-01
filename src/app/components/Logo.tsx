interface LogoProps {
  className?: string;
  size?: number; // width and height in px
}

export default function Logo({ className = '', size = 120 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} transition-transform duration-300`}
      id="oficial-logo-banca"
    >
      {/* Background container or grouping */}
      <g>
        {/* 1. Circular Golden/Beige Swoosh */}
        <path
          d="M50 80C42 110 46 140 68 158C90 176 122 174 142 155C158 138 160 110 152 88"
          stroke="#D9C19E"
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
          id="logo-gold-swoosh"
        />

        {/* 2. Bar Chart inside the basket */}
        {/* Yellow Bar (Left) */}
        <rect
          x="78"
          y="94"
          width="13"
          height="12"
          rx="2"
          fill="#FACC15"
          id="logo-chart-bar-left"
        />
        {/* Gold/Orange Bar (Center) */}
        <rect
          x="94"
          y="85"
          width="13"
          height="21"
          rx="2"
          fill="#F97316"
          id="logo-chart-bar-center"
        />
        {/* Green Bar (Right) */}
        <rect
          x="110"
          y="73"
          width="13"
          height="33"
          rx="2"
          fill="#16A34A"
          id="logo-chart-bar-right"
        />

        {/* 3. Shopping Basket (Orange) */}
        <g id="logo-shopping-basket">
          {/* Basket Handle */}
          <path
            d="M109 106L129 96"
            stroke="#E05A17"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {/* Basket Rim (Rounded Rectangle) */}
          <rect
            x="66"
            y="107"
            width="68"
            height="8"
            rx="4"
            fill="#F97316"
          />
          {/* Basket Body (Curved base polygon) */}
          <path
            d="M71 115L78 143C78.5 145.5 81 147 83.5 147H120.5C123 147 125.5 145.5 126 143L133 115H71Z"
            fill="#E05A17"
          />
          {/* Basket Slots / Vertical pill-like accents */}
          <rect
            x="85"
            y="120"
            width="4"
            height="18"
            rx="2"
            fill="#FBEFE3"
            fillOpacity="0.8"
          />
          <rect
            x="100"
            y="120"
            width="4"
            height="18"
            rx="2"
            fill="#FBEFE3"
            fillOpacity="0.8"
          />
          <rect
            x="115"
            y="120"
            width="4"
            height="18"
            rx="2"
            fill="#FBEFE3"
            fillOpacity="0.8"
          />
        </g>

        {/* 4. Store Canopy / Awning on top */}
        <g id="logo-store-awning">
          {/* Canopy Top Border / Roof base */}
          <path
            d="M55 45H145L138 25H62L55 45Z"
            fill="#D4BFA7"
            fillOpacity="0.4"
          />
          {/* Individual Canopy Stripes (alternating beige / brown stripes) */}
          {/* Stripe 1 (Left scalloped tile) */}
          <path
            d="M55 45H73L68 25H62L55 45Z"
            fill="#B68B5E"
          />
          <path
            d="M55 45C55 49.5 59 53 64 53C69 53 73 49.5 73 45H55Z"
            fill="#B68B5E"
          />

          {/* Stripe 2 */}
          <path
            d="M73 45H91L89 25H83L73 45Z"
            fill="#E4C7A1"
          />
          <path
            d="M73 45C73 49.5 77 53 82 53C87 53 91 49.5 91 45H73Z"
            fill="#E4C7A1"
          />

          {/* Stripe 3 */}
          <path
            d="M91 45H109L109 25H101L91 45Z"
            fill="#B68B5E"
          />
          <path
            d="M91 45C91 49.5 95 53 100 53C105 53 109 49.5 109 45H91Z"
            fill="#B68B5E"
          />

          {/* Stripe 4 */}
          <path
            d="M109 45H127L123 25H117L109 45Z"
            fill="#E4C7A1"
          />
          <path
            d="M109 45C109 49.5 113 53 118 53C123 53 127 49.5 127 45H109Z"
            fill="#E4C7A1"
          />

          {/* Stripe 5 (Right scalloped tile) */}
          <path
            d="M127 45H145L138 25H132L127 45Z"
            fill="#B68B5E"
          />
          <path
            d="M127 45C127 49.5 131 53 136 53C141 53 145 49.5 145 45H127Z"
            fill="#B68B5E"
          />
        </g>
      </g>
    </svg>
  );
}
