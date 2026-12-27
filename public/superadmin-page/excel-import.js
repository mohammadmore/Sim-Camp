// Creating a camp from an Excel file.

function showExcelGuide() {
    showModal('excelGuideModal', 'flex');
    if(typeof refreshIcons === "function") refreshIcons();

}

function closeExcelGuide() {
    hideModal('excelGuideModal');
    const errDiv = document.getElementById("excelErrors");
    if (errDiv) errDiv.style.display = "none";
    const fileInput = document.getElementById('excelUpload');
    if (fileInput) fileInput.value = '';
}

function handleExcelUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    const errDiv = document.getElementById("excelErrors");
    if (errDiv) errDiv.style.display = "none";

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            let errors = [];
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, {type: 'array'});
            
            if (workbook.SheetNames.length === 0) {
                errors.push("فایل اکسل خالی است و هیچ شیتی ندارد.");
            } else {
                const firstSheetName = workbook.SheetNames[0];
                const mainSheet = workbook.Sheets[firstSheetName];
                const rows = XLSX.utils.sheet_to_json(mainSheet, {header: 1});
                
                if (rows.length < 2) {
                    errors.push("شیت اول فایل اکسل خالی است یا فقط هدر دارد.");
                } else {
                    let orgName = rows[1][0] ? String(rows[1][0]).trim() : "";
                    let campTitle = rows[1][1] ? String(rows[1][1]).trim() : "";
                    let logoUrl = rows[1][2] ? String(rows[1][2]).trim() : "";
                    
                    let stages = [];
                    let teams = [];
                    for (let i = 1; i < rows.length; i++) {
                        if (!rows[i]) continue;
                        if (rows[i][3]) {
                            let stageName = String(rows[i][3]).trim();
                            if (stageName) stages.push({ id: Date.now() + 's' + i, name: stageName });
                        }
                        if (rows[i][4]) {
                            let teamName = String(rows[i][4]).trim();
                            let teamColor = '#ffffff';
                            if (rows[i][5]) {
                                let inputColor = String(rows[i][5]).trim().toLowerCase();
                                if (!inputColor.startsWith('#')) {
                                    inputColor = '#' + inputColor;
                                }
                                if (COLORS.includes(inputColor)) {
                                    teamColor = inputColor;
                                }
                            }
                            let teamImage = rows[i][6] ? String(rows[i][6]).trim() : '';
                            if (teamName) teams.push({ id: Date.now() + 't' + i, name: teamName, color: teamColor, image: teamImage, score: 0, stageScores: {} });
                        }
                    }

                    if (!campTitle) errors.push("عنوان مسابقه در شیت اول (ستون دوم، ردیف دوم) یافت نشد.");
                    if (teams.length === 0) errors.push("هیچ تیمی در شیت اول (ستون پنجم) یافت نشد. حداقل یک تیم وارد کنید.");
                    if (stages.length === 0) errors.push("هیچ مرحله‌ای در شیت اول (ستون چهارم) یافت نشد. حداقل یک مرحله وارد کنید.");
                    
                    let users = [];
                    let hasOp = false;
                    if (workbook.SheetNames.length > 1) {
                        const secondSheetName = workbook.SheetNames[1];
                        const usersSheet = workbook.Sheets[secondSheetName];
                        const rows2 = XLSX.utils.sheet_to_json(usersSheet, {header: 1});
                        
                        for (let i = 1; i < rows2.length; i++) {
                            if (!rows2[i]) continue;
                            
                            let fullName = rows2[i][0] ? String(rows2[i][0]).trim() : "";
                            let username = rows2[i][1] ? String(rows2[i][1]).trim() : "";
                            let password = rows2[i][2] ? String(rows2[i][2]).trim() : "";
                            let roleStr = rows2[i][3] ? String(rows2[i][3]).trim() : "";
                            let profilePic = rows2[i][4] ? String(rows2[i][4]).trim() : "";
                            
                            // if username or password is provided but missing the other
                            if ((username && !password) || (!username && password)) {
                                errors.push(`در شیت دوم، ردیف ${i + 1}: هم نام کاربری و هم رمز عبور الزامی است.`);
                                continue;
                            }
                            if (!username || !password) continue;
                            
                            let firstName = fullName;
                            let lastName = "";
                            const spaceIndex = fullName.indexOf(' ');
                            if (spaceIndex !== -1) {
                                firstName = fullName.substring(0, spaceIndex);
                                lastName = fullName.substring(spaceIndex + 1);
                            }
                            
                            let role = 'operator';
                            // Persian, English or Arabic role names in the sheet.
                            const rs = roleStr.toLowerCase();
                            if (/سرداور|ارشد|head|chief|senior|رئيس/.test(rs)) role = 'head_referee';
                            else if (/داور|referee|judge|حكم|حَكَم/.test(rs)) role = 'referee';
                            
                            if (role === 'operator' || role === 'head_referee') hasOp = true;

                            users.push({
                                id: 'u_' + Math.random().toString(36).substr(2, 9),
                                firstName,
                                lastName,
                                username,
                                password,
                                role,
                                profilePic
                            });
                        }
                    }
                    
                    if (errors.length > 0) {
                        // show errors
                        if (errDiv) {
                            errDiv.innerHTML = "<b>ایرادات یافت شده در فایل اکسل:</b><ul style='margin-top: 10px; margin-bottom: 0; padding-right: 20px;'>" + errors.map(e => "<li>" + esc(e) + "</li>").join('') + "</ul>";
                            errDiv.style.display = "block";
                        }
                        return;
                    }

                    const firstOp = users.find(u => u.role === 'operator' || u.role === 'head_referee');
                    const generatedOpPassword = firstOp ? null : Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
                    let opPassword = firstOp ? firstOp.password : generatedOpPassword;

                    const newCamp = {
                        orgName: orgName,
                        title: campTitle,
        campType: 'simple',
                        password: opPassword,
                        logo: logoUrl,
                        numLang: "fa",
                        dir: "rtl",
                        locked: false,
                        stages: stages,
                        teams: teams,
                        users: users
                    };

                    fetch('/setup', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(newCamp)
                    })
                    .then(res => res.json())
                    .then(resData => {
                        if (resData.success) {
                            uiAlert("مسابقه با موفقیت از اکسل ایجاد شد!" + (generatedOpPassword ? "\n\nرمز ورود اپراتور اصلی (نام کاربری admin): " + generatedOpPassword + "\nاین رمز را یادداشت کنید." : ""));
                            closeExcelGuide();
                            loadCamps();
                        } else {
                            uiAlert("خطا در ایجاد مسابقه: " + (resData.message || resData.error));
                        }
                    });
                }
            }
        } catch (error) {
            if (errDiv) {
                errDiv.innerHTML = "<b>خطا در پردازش فایل:</b> " + esc(error);
                errDiv.style.display = "block";
            } else {
                uiAlert("خطا در پردازش فایل اکسل: " + error);
            }
        }
        event.target.value = "";
    };
    reader.readAsArrayBuffer(file);
}
