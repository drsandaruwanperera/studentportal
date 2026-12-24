// OTP password reset (SMS) — login page modal.
// Flow: Student ID -> OTP to phone on file -> new password.
(function () {
    var ENDPOINT = "https://asia-south1-answersheet2026.cloudfunctions.net/otpPasswordReset";
    // Dialog blocks SMS 20:00-08:00 Asia/Colombo. OTP is the only
    // forgot-password path now, so say clearly when it is unavailable
    // and what to do instead. Keep in sync with functions/index.js.
    var BLACKOUT_MESSAGE = "SMS OTP is unavailable between 8:00 PM and 8:00 AM (Sri Lanka time). Please try again after 8:00 AM, or contact the admin for help.";
    function isBlackoutColombo() {
        try {
            var hour = Number(new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Colombo", hour: "2-digit", hour12: false
            }).format(new Date()));
            return hour >= 20 || hour < 8;
        } catch (e) {
            return false; // server still enforces the blackout
        }
    }
    var openBtn = document.getElementById("otpResetOpen");
    if (!openBtn) return;

    var overlay = document.createElement("div");
    overlay.id = "otpResetOverlay";
    overlay.hidden = true;
    overlay.innerHTML =
        '<div class="otp-card" role="dialog" aria-modal="true" aria-labelledby="otpTitle">' +
        '<button type="button" class="otp-close" id="otpClose" aria-label="Close">×</button>' +
        '<h3 id="otpTitle">Reset Password with SMS OTP</h3>' +
        '<p class="otp-sub">Enter your Student ID. We will send a 6-digit OTP to the mobile number on your account.</p>' +
        '<label>Student ID<input id="otpStudentId" autocomplete="username" placeholder="Enter your Student ID"></label>' +
        '<button type="button" class="otp-btn" id="otpSendBtn">Send OTP</button>' +
        '<div id="otpStep2" hidden>' +
        '<label>OTP Code<input id="otpCode" inputmode="numeric" maxlength="6" placeholder="6-digit code"></label>' +
        '<label>New Password<input id="otpNewPassword" type="password" autocomplete="new-password" placeholder="At least 6 characters"></label>' +
        '<label>Confirm New Password<input id="otpConfirmPassword" type="password" autocomplete="new-password" placeholder="Re-enter new password"></label>' +
        '<button type="button" class="otp-btn" id="otpVerifyBtn">Change Password</button>' +
        '</div>' +
        '<p class="otp-msg" id="otpMsg" role="status"></p>' +
        '<p class="otp-note">OTP is valid for 5 minutes. SMS OTP is unavailable between 8:00 PM and 8:00 AM (Sri Lanka time) — please try again after 8:00 AM, or contact the admin for help. No mobile number on your account? Contact the admin.</p>' +
        '</div>';
    document.body.appendChild(overlay);

    var style = document.createElement("style");
    style.textContent =
        '#otpResetOverlay{position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:9998;display:flex;align-items:center;justify-content:center;padding:18px}' +
        '#otpResetOverlay[hidden]{display:none}' +
        '.otp-card{position:relative;width:min(420px,100%);background:#0d1420;border:1px solid rgba(166,255,46,.35);border-radius:18px;padding:26px;color:#fff;font-family:inherit}' +
        '.otp-card h3{margin:0 0 8px;font-size:20px}.otp-sub{color:#9aa3ad;font-size:13px;line-height:1.6;margin:0 0 16px}' +
        '.otp-card label{display:block;font-size:12px;font-weight:700;margin:12px 0 6px;color:#c7cdd4}' +
        '.otp-card input{width:100%;box-sizing:border-box;margin-top:6px;padding:12px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#070b12;color:#fff;font-size:15px}' +
        '.otp-btn{width:100%;margin-top:16px;padding:13px;border:0;border-radius:11px;background:#A6FF2E;color:#000;font-weight:800;cursor:pointer}' +
        '.otp-btn:disabled{opacity:.55;cursor:wait}' +
        '.otp-close{position:absolute;top:12px;right:14px;background:none;border:0;color:#9aa3ad;font-size:24px;cursor:pointer}' +
        '.otp-msg{min-height:20px;font-size:13px;margin:14px 0 0;color:#A6FF2E}.otp-msg.error{color:#ff9aa5}' +
        '.otp-note{color:#71809a;font-size:11px;line-height:1.6;margin:10px 0 0}';
    document.head.appendChild(style);

    function $(id) { return document.getElementById(id); }
    function msg(text, isError) {
        var el = $("otpMsg");
        el.textContent = text || "";
        el.classList.toggle("error", !!isError);
    }
    function post(body) {
        return fetch(ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        }).then(function (r) { return r.json(); });
    }

    openBtn.addEventListener("click", function () {
        overlay.hidden = false;
        var sid = document.getElementById("studentId");
        if (sid && sid.value) $("otpStudentId").value = sid.value;
        if (isBlackoutColombo()) {
            msg(BLACKOUT_MESSAGE, true);
            $("otpSendBtn").disabled = true;
        } else {
            msg("");
            $("otpSendBtn").disabled = false;
        }
        $("otpStudentId").focus();
    });
    $("otpClose").addEventListener("click", function () { overlay.hidden = true; });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.hidden = true; });

    $("otpSendBtn").addEventListener("click", function () {
        // Re-check at click time: the blackout may have started
        // while the modal was open.
        if (isBlackoutColombo()) { msg(BLACKOUT_MESSAGE, true); return; }
        var studentId = $("otpStudentId").value.trim().toUpperCase();
        if (!studentId) { msg("Enter your Student ID.", true); return; }
        var btn = $("otpSendBtn");
        btn.disabled = true; btn.textContent = "Sending…"; msg("");
        post({ action: "request", studentId: studentId }).then(function (r) {
            msg(r.message || "", !r.ok);
            if (r.ok) { $("otpStep2").hidden = false; $("otpCode").focus(); }
        }).catch(function () {
            msg("Could not send OTP just now. Please try again.", true);
        }).finally(function () {
            btn.disabled = false; btn.textContent = "Send OTP";
        });
    });

    $("otpVerifyBtn").addEventListener("click", function () {
        var studentId = $("otpStudentId").value.trim().toUpperCase();
        var code = $("otpCode").value.trim();
        var pw = $("otpNewPassword").value;
        var confirm = $("otpConfirmPassword").value;
        if (!/^\d{6}$/.test(code)) { msg("Enter the 6-digit OTP.", true); return; }
        if (pw.length < 6) { msg("New password must be at least 6 characters.", true); return; }
        if (pw !== confirm) { msg("Passwords do not match.", true); return; }
        var btn = $("otpVerifyBtn");
        btn.disabled = true; btn.textContent = "Changing…"; msg("");
        post({ action: "verify", studentId: studentId, code: code, newPassword: pw }).then(function (r) {
            msg(r.message || "", !r.ok);
            if (r.ok) {
                setTimeout(function () { overlay.hidden = true; }, 1600);
            }
        }).catch(function () {
            msg("Could not change password just now. Please try again.", true);
        }).finally(function () {
            btn.disabled = false; btn.textContent = "Change Password";
        });
    });
})();
