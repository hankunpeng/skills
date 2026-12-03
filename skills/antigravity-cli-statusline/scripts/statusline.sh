#!/bin/bash
# Antigravity CLI 自定义状态栏脚本
# 1. 优先使用 .quota[...].reset_time 减去当前系统时间动态计算剩余秒数，缺失或解析失败时回退至 reset_in_seconds。
# 2. 单次 exec jq 完成全部 JSON 解析（兼容单行与多行输入）、CJK/宽 Emoji 列宽计算与 6 级响应式降级。

PATH="${PATH}:/opt/homebrew/bin:/usr/local/bin"

home_dir="${HOME:-}"
if [ -z "$home_dir" ]; then
  username="${USER:-$(whoami)}"
  home_dir=$(eval echo "~$username")
  if [ -z "$home_dir" ] || [ "$home_dir" = "~$username" ]; then
    if [ "$(uname)" = "Darwin" ]; then
      home_dir="/Users/$username"
    else
      home_dir="/home/$username"
    fi
  fi
fi
home_dir="${home_dir%/}"

exec jq -r --arg home "$home_dir" '
  # 解析配额桶剩余重置秒数：优先用 reset_time - now 实时计算，失败或缺失时回退 reset_in_seconds
  def parse_reset_sec($b):
    if $b == null then 0
    elif ($b.reset_time // "") != "" then
      (
        try (
          ($b.reset_time
            | sub("\\.[0-9]+(?<tz>Z|[+-][0-9]{2}:[0-9]{2})$"; "\(.tz)")
          ) as $s
          | if ($s | test("Z$")) then
              ($s | fromdateiso8601) - now
            elif ($s | test("[+-][0-9]{2}:[0-9]{2}$")) then
              (($s[0:19] + "Z") | fromdateiso8601)
              - (
                  (if $s[19:20] == "+" then 1 else -1 end)
                  * (($s[20:22] | tonumber) * 3600 + ($s[23:25] | tonumber) * 60)
                )
              - now
            else
              ($b.reset_in_seconds // 0)
            end
        ) catch ($b.reset_in_seconds // 0)
      ) | floor | if . < 0 then 0 else . end
    else
      ($b.reset_in_seconds // 0) | floor | if . < 0 then 0 else . end
    end;

  # 计算终端显示列宽（宽 Emoji 📂📜⏳⌛ 与中日韩全角字符按 2 列宽计）
  def display_width:
    [ explode[] |
      if . == 128194 or . == 128220 or . == 9203 or . == 8987
         or (. >= 19968 and . <= 40959)
         or (. >= 12288 and . <= 12351)
         or (. >= 65281 and . <= 65376)
      then 2 else 1 end
    ] | add // 0;

  def fmt_tokens($n):
    if $n >= 1000000 then "\(($n / 1000000) | round)M"
    else "\(($n / 1000) | round)k"
    end;

  # 24-bit TrueColor 颜色阈值
  def quota_color($pct):
    if $pct <= 30 then "\u001b[38;2;242;80;34m"    # #F25022
    elif $pct <= 60 then "\u001b[38;2;255;185;0m"  # #FFB900
    else "\u001b[38;2;127;186;0m"                  # #7FBA00
    end;

  def ctx_color($pct):
    if $pct <= 10 then "\u001b[38;2;127;186;0m"    # #7FBA00
    elif $pct <= 20 then "\u001b[38;2;255;185;0m"  # #FFB900
    else "\u001b[38;2;242;80;34m"                  # #F25022
    end;

  (.cwd // "") as $cwd_full
  | (if ($home != "" and ($cwd_full == $home or ($cwd_full | startswith($home + "/"))))
     then "~" + ($cwd_full[($home | length):])
     else $cwd_full end) as $cwd_formatted
  | ($cwd_full | sub("/+$"; "") | split("/") | last // "") as $cwd_base
  | (.model.display_name // "Gemini") as $model_name
  | (.terminal_width // 80) as $term_w
  | (.agent_state // "idle") as $agent_state

  # 根据模型名称匹配配额组
  | (if ($model_name | test("[Aa]rgon")) then "argon"
     elif ($model_name | test("[Cc]laude|[Ss]onnet|[Oo]pus|[Hh]aiku|[Gg][Pp][Tt]|[Oo][Ss][Ss]|3[Pp]")) then "3p"
     else "gemini" end) as $qgroup

  | (if $qgroup == "argon" then
       (.quota["gemini-argon-wtu-5h"] // .quota["gemini-argon-5h"] // ([.quota // {} | to_entries[] | select(.key | test("argon.*5h$")) | .value][0]))
     elif $qgroup == "3p" then .quota["3p-5h"]
     else .quota["gemini-5h"] end) as $b5h

  | (if $qgroup == "argon" then
       (.quota["gemini-argon-wtu-weekly"] // .quota["gemini-argon-weekly"] // ([.quota // {} | to_entries[] | select(.key | test("argon.*weekly$")) | .value][0]))
     elif $qgroup == "3p" then .quota["3p-weekly"]
     else .quota["gemini-weekly"] end) as $b7d

  # 5H 配额与动态倒计时
  | ($b5h != null and (($b5h.disabled // false) | not)) as $has_5h
  | (if $has_5h then (($b5h.remaining_fraction // 0) * 10000 | round / 100) else 0 end) as $q5h_pct
  | (if $has_5h then parse_reset_sec($b5h) else 0 end) as $q5h_sec
  | ($has_5h and $q5h_sec > 0) as $has_5h_timer
  | (($q5h_sec / 3600) | floor) as $h5
  | ((($q5h_sec % 3600) / 60) | floor) as $m5
  | (if $h5 < 1 then "⌛" else "⏳" end) as $emoji_5h
  | (if $has_5h_timer then "\($h5)h \($m5)m" else "" end) as $time_5h_str

  # Weekly (7D) 配额与动态倒计时
  | ($b7d != null and (($b7d.disabled // false) | not)) as $has_7d
  | (if $has_7d then (($b7d.remaining_fraction // 0) * 10000 | round / 100) else 0 end) as $q7d_pct
  | (if $has_7d then parse_reset_sec($b7d) else 0 end) as $q7d_sec
  | ($has_7d and $q7d_sec > 0) as $has_7d_timer
  | (($q7d_sec / 86400) | floor) as $d7
  | ((($q7d_sec % 86400) / 3600) | floor) as $h7
  | ((($q7d_sec % 3600) / 60) | floor) as $m7
  | (if (($q7d_sec / 3600) | floor) < 1 then "⌛" else "⏳" end) as $emoji_7d
  | (if $has_7d_timer then (if $d7 > 0 then "\($d7)d \($h7)h" else "\($h7)h \($m7)m" end) else "" end) as $time_7d_str

  # 上下文窗口 Token 统计
  | ((.context_window.used_percentage // 0) * 10 | round / 10) as $ctx_pct
  | (if .context_window then fmt_tokens(.context_window.total_input_tokens // 0) else "0k" end) as $ctx_tok
  | (if .context_window then fmt_tokens(.context_window.context_window_size // 0) else "0k" end) as $ctx_lim

  | (if ($agent_state == "idle" or $agent_state == "") then "? for shortcuts" else "\($agent_state)..." end) as $init_left

  | def build_plain($st):
      "📂 \($st.cwd) | ● \($st.model) | "
      + (if $st.tok_detail then "📜 \($ctx_pct)% (\($ctx_tok)/\($ctx_lim))" else "📜 \($ctx_pct)%" end)
      + (if $has_5h then
           (if $st.t5 then " | \($emoji_5h) \($time_5h_str) | 5H: \($q5h_pct)%" else " | 5H: \($q5h_pct)%" end)
         else "" end)
      + (if $has_7d then
           (if $st.t7 then " | \($emoji_7d) \($time_7d_str) | 7D: \($q7d_pct)%" else " | 7D: \($q7d_pct)%" end)
         else "" end);

    def fits($st):
      (($st.left | display_width) + 2 + (build_plain($st) | display_width)) <= $term_w;

    # 响应式宽度自适应（按优先级逐级精简）
    {
      cwd: $cwd_formatted,
      model: $model_name,
      tok_detail: true,
      t5: $has_5h_timer,
      t7: $has_7d_timer,
      left: $init_left
    }
  | if (fits(.) | not) and .t7 then .t7 = false else . end
  | if (fits(.) | not) and .t5 then .t5 = false else . end
  | if (fits(.) | not) and .tok_detail then .tok_detail = false else . end
  | if (fits(.) | not) and ((.cwd | length) > 15) then .cwd = ".../\($cwd_base)" else . end
  | if (fits(.) | not) then .model = (.model | sub(" ?\\((Low|Medium|High|XHigh|Max)\\)"; "")) else . end
  | if (fits(.) | not) and (.left == "? for shortcuts") then .left = "?" else . end
  | . as $st
  | (build_plain($st) | display_width) as $right_w
  | ($st.left | display_width) as $left_w
  | ([1, ($term_w - $left_w - $right_w)] | max) as $pad_n
  | (" " * $pad_n) as $pad
  | "\u001b[32m|\u001b[0m" as $sep
  | ctx_color($ctx_pct) as $c_ctx
  | quota_color($q5h_pct) as $c_5h
  | quota_color($q7d_pct) as $c_7d
  | (
      "📂 \u001b[34m\($st.cwd)\u001b[0m \($sep) \u001b[32m●\u001b[0m \u001b[37m\($st.model)\u001b[0m \($sep) "
      + (if $st.tok_detail then "\($c_ctx)📜 \($ctx_pct)% (\($ctx_tok)/\($ctx_lim))\u001b[0m" else "\($c_ctx)📜 \($ctx_pct)%\u001b[0m" end)
      + (if $has_5h then
           " \($sep) " + (if $st.t5 then "\($emoji_5h) \($time_5h_str) \($sep) \($c_5h)5H: \($q5h_pct)%\u001b[0m" else "\($c_5h)5H: \($q5h_pct)%\u001b[0m" end)
         else "" end)
      + (if $has_7d then
           " \($sep) " + (if $st.t7 then "\($emoji_7d) \($time_7d_str) \($sep) \($c_7d)7D: \($q7d_pct)%\u001b[0m" else "\($c_7d)7D: \($q7d_pct)%\u001b[0m" end)
         else "" end)
    ) as $right_colored
  | "\u001b[90m\($st.left)\u001b[0m\($pad)\($right_colored)"
'
