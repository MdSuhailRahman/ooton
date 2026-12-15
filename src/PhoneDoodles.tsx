// Separate viewBoxes keep the hand-drawn curves proportional on short and tall screens.
export default function PhoneDoodles(){
  return <div className="phone-doodles" aria-hidden="true">
    <svg className="sky-stars" viewBox="0 0 94 89" fill="none">
      <path d="M34 8Q35 27 51 29Q35 31 33 50C31 36 27 31 16 30Q32 27 34 8Z
        M64 38Q66 47 74 48Q66 49 64 59Q63 50 55 49Q63 47 64 38Z
        M17 58l-5 6m15-2-1 9m-9-51-6-4M62 13v9m-4-5 8 1"/>
      <circle cx="47" cy="74" r="1.6"/><circle cx="81" cy="31" r="1"/>
    </svg>
    <svg className="sky-plane" viewBox="0 0 126 88" fill="none">
      <path d="M73 26 114 8 99 46 88 34 82 42 81 31 73 26ZM81 31 114 8 88 34M82 42l6-8"/>
      <path strokeDasharray="4 5" d="M4 67C25 82 57 72 53 60C49 47 32 63 44 69C56 76 73 58 78 47"/>
      <path d="m70 12-3-6m-4 12-7-1m55 37 2 7m3-5-8 2"/>
    </svg>
    <svg className="hill-lines" viewBox="0 0 155 74" fill="none">
      <path d="M-3 52Q13 44 27 32L38 23Q42 20 46 25L62 40M47 52 81 17Q85 12 89 18C105 37 111 46 135 52
        M69 29l10 1 5-5 8 5 8-1M-3 56Q15 50 34 55T71 55Q96 50 116 56T156 55
        M9 63q10-3 24 0m55-2q12-3 29 1"/>
      <path d="M13 30a12 12 0 0 1 21-11M10 18l-6-3m18-7V2m-7 9-3-5"/>
    </svg>
    <svg className="tide-lines" viewBox="0 0 117 72" fill="none">
      <path d="M3 45Q17 37 31 44T58 44T86 44T118 43M29 55Q44 62 58 55T86 55T118 54M71 63q7-3 17 1
        M50 18q6-5 12 2 5-8 12-7M83 26q4-4 9 0 5-7 10-5"/>
    </svg>
  </div>
}
