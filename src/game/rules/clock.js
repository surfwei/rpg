/** @param {number} time Simulated minutes since the beginning of day one. */
export function campaignDay(time) {
  return Math.floor(time / 1440) + 1;
}

/** @param {number} time Simulated minutes since the beginning of day one. */
export function campaignClock(time) {
  const hour = Math.floor((time % 1440) / 60);
  let period = "夜晚";
  if (hour >= 5 && hour < 8) period = "黎明";
  else if (hour >= 8 && hour < 12) period = "上午";
  else if (hour >= 12 && hour < 17) period = "下午";
  else if (hour >= 17 && hour < 21) period = "傍晚";
  return { day: campaignDay(time), hour, minute: time % 60, period };
}
