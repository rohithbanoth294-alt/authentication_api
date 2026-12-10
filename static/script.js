
const $ = (id) => document.getElementById(id);

let recoveryUsername = "";
let recoveryQuestions = [];

function getToken() {
    return sessionStorage.getItem("access_token");
}

function notify(message, type = "error") {
    $("notification").textContent = message;
    $("notification").className = `notification ${type}`;
    $("notification").hidden = false;
}

function clearNotification() {
    $("notification").hidden = true;
    $("notification").textContent = "";
}

function showPage(page) {
    clearNotification();

    document.querySelectorAll(".screen").forEach(screen => {
        screen.hidden = screen.id !== page;
    });

    window.scrollTo(0, 0);
}

function getErrorMessage(detail) {
    if (typeof detail === "string") {
        return detail;
    }

    if (Array.isArray(detail)) {
        return detail.map(error => {
            const field = (error.loc || [])
                .filter(value => value !== "body")
                .join(".");

            return `${field ? field + ": " : ""}${error.msg}`;
        }).join(" | ");
    }

    return "Something went wrong. Please try again.";
}

async function api(path, method = "GET", body = null, authenticated = false) {

    const headers = {
        "Content-Type": "application/json"
    };

    if (authenticated) {
        const token = getToken();

        if (!token) {
            throw new Error("Please sign in first.");
        }

        headers.Authorization = `Bearer ${token}`;
    }

    const options = {
        method: method,
        headers: headers,
        cache: "no-store"
    };

    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    let response;

    try {
        response = await fetch(path, options);
    } catch (error) {
        throw new Error("Unable to connect to the backend.");
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const error = new Error(getErrorMessage(data.detail));
        error.status = response.status;
        throw error;
    }

    return data;
}

async function runForm(event, action) {

    event.preventDefault();
    clearNotification();

    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');

    button.disabled = true;

    const originalText = button.textContent;
    button.textContent = "Please wait...";

    try {
        await action();
    } catch (error) {
        notify(error.message);
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
}

function createInput(type, placeholder) {

    const input = document.createElement("input");

    input.type = type;
    input.placeholder = placeholder;
    input.required = true;
    input.maxLength = 200;
    input.autocomplete = "off";

    return input;
}

function createLabel(text, inputId) {
    const label = document.createElement("label");
    label.textContent = text;
    label.htmlFor = inputId;
    return label;
}

function refreshQuestionOptions(container) {

    const selects = [...container.querySelectorAll("select")];

    const selected = selects.map(select => select.value);

    selects.forEach((select, index) => {
        [...select.options].forEach(option => {
            option.disabled =
                option.value !== "" &&
                selected.some((value, otherIndex) =>
                    otherIndex !== index &&
                    value === option.value
                );
        });
    });
}

async function loadQuestionSelectors(containerId) {

    const questions = await api("/security-questions");

    if (!Array.isArray(questions) || questions.length < 3) {
        throw new Error("Security questions are unavailable.");
    }

    const container = $(containerId);
    container.replaceChildren();

    for (let i = 1; i <= 3; i++) {

        const card = document.createElement("div");
        card.className = "question-card";

        const select = document.createElement("select");
        select.id = `${containerId}-question-${i}`;
        select.required = true;

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select a question";
        select.appendChild(placeholder);

        questions.forEach(question => {

            const option = document.createElement("option");

            option.value = question.id;
            option.textContent = question.question;

            select.appendChild(option);
        });

        const answer = createInput("password", "Enter your answer");
        answer.id = `${containerId}-answer-${i}`;

        card.append(
            createLabel(`Security question ${i}`, select.id),
            select,
            createLabel("Your answer", answer.id),
            answer
        );

        container.appendChild(card);

        select.addEventListener("change", () => {
            refreshQuestionOptions(container);
        });
    }
}

function collectSecurityAnswers(containerId) {

    const cards = $(containerId).querySelectorAll(".question-card");

    const answers = [...cards].map(card => ({
        question_id: Number(card.querySelector("select").value),
        answer: card.querySelector("input").value.trim()
    }));

    if (
        answers.length !== 3 ||
        answers.some(item => !item.question_id || !item.answer)
    ) {
        throw new Error("Please select and answer all three security questions.");
    }

    const ids = answers.map(item => item.question_id);

    if (new Set(ids).size !== 3) {
        throw new Error("Security questions must be different.");
    }

    return answers;
}

function displayRecoveryQuestions(questions) {

    const container = $("recovery-questions");
    container.replaceChildren();

    questions.forEach((question, index) => {

        const card = document.createElement("div");
        card.className = "question-card";

        const answer = createInput("password", "Enter your answer");
        answer.id = `recovery-answer-${index}`;

        card.append(
            createLabel(question.question, answer.id),
            answer
        );

        container.appendChild(card);
    });
}

async function loadProfile() {

    const data = await api("/profile", "GET", null, true);

    $("welcome-message").textContent = `Welcome, ${data.username}!`;
    $("avatar").textContent = data.username.charAt(0).toUpperCase();

    $("profile-id").textContent = data.user_id;
    $("profile-username").textContent = data.username;
    $("profile-email").textContent = data.email;

    $("profile-created").textContent =
        data.created_at
            ? new Date(data.created_at).toLocaleDateString()
            : "Not available";

    $("profile-security").textContent =
        data.security_questions_configured
            ? "Configured"
            : "Not configured";

    $("profile-security").className =
        data.security_questions_configured ? "status" : "";

    $("setup-button").hidden =
        data.security_questions_configured;

    showPage("profile");
}

function logout() {

    sessionStorage.removeItem("access_token");

    recoveryUsername = "";
    recoveryQuestions = [];

    document.querySelectorAll("form").forEach(form => {
        form.reset();
    });

    [
        "profile-id",
        "profile-username",
        "profile-email",
        "profile-created",
        "profile-security"
    ].forEach(id => {
        $(id).textContent = "";
    });

    $("avatar").textContent = "U";
    $("welcome-message").textContent = "Welcome!";
    $("recovery-questions").replaceChildren();

    showPage("signin");

    notify("You have been logged out.", "success");
}

document.querySelectorAll("[data-page]").forEach(button => {

    button.addEventListener("click", async () => {

        const page = button.dataset.page;

        try {

            clearNotification();
            button.disabled = true;

            if (page === "signup") {
                await loadQuestionSelectors("signup-questions");
            }

            if (page === "setup") {
                if (!getToken()) {
                    throw new Error("Please sign in first.");
                }

                await loadQuestionSelectors("setup-questions");
            }

            if (page === "profile") {
                await loadProfile();
                return;
            }

            showPage(page);

        } catch (error) {

            if (error.status === 401 || error.status === 403) {
                logout();
                notify("Your session is unavailable. Please sign in.");
            } else {
                notify(error.message);
            }

        } finally {
            button.disabled = false;
        }
    });
});

$("signup-form").addEventListener("submit", event => {

    runForm(event, async () => {

        const password = $("signup-password").value;
        const confirm = $("signup-confirm").value;

        if (password !== confirm) {
            throw new Error("Passwords do not match.");
        }

        const payload = {
            username: $("signup-username").value,
            email: $("signup-email").value,
            password: password,
            security_answers: collectSecurityAnswers("signup-questions")
        };

        const data = await api("/signup", "POST", payload);

        $("signup-form").reset();

        showPage("signin");

        $("signin-username").value = payload.username;

        notify(data.message, "success");
    });
});

$("signin-form").addEventListener("submit", event => {

    runForm(event, async () => {

        const payload = {
            username: $("signin-username").value,
            password: $("signin-password").value
        };

        const data = await api("/signin", "POST", payload);

        sessionStorage.setItem("access_token", data.access_token);

        $("signin-form").reset();

        try {
            await loadProfile();
        } catch (error) {
            sessionStorage.removeItem("access_token");
            throw error;
        }

        notify(data.message, "success");
    });
});

$("forgot-form").addEventListener("submit", event => {

    runForm(event, async () => {

        const username = $("forgot-username").value;

        const data = await api("/forgot-password", "POST", {
            username: username
        });

        recoveryUsername = username;
        recoveryQuestions = data.security_questions;

        $("reset-form").reset();

        displayRecoveryQuestions(recoveryQuestions);

        showPage("reset");
    });
});

$("reset-form").addEventListener("submit", event => {

    runForm(event, async () => {

        const password = $("reset-password").value;
        const confirm = $("reset-confirm").value;

        if (password !== confirm) {
            throw new Error("Passwords do not match.");
        }

        const answers = recoveryQuestions.map((question, index) => ({
            question_id: question.question_id,
            answer: $(`recovery-answer-${index}`).value.trim()
        }));

        if (answers.length !== 3 || answers.some(item => !item.answer)) {
            throw new Error("Please answer all three security questions.");
        }

        const payload = {
            username: recoveryUsername,
            security_answers: answers,
            new_password: password,
            confirm_password: confirm
        };

        const data = await api("/reset-password", "POST", payload);

        sessionStorage.removeItem("access_token");

        $("reset-form").reset();
        $("forgot-form").reset();
        $("recovery-questions").replaceChildren();

        showPage("signin");

        $("signin-username").value = recoveryUsername;

        recoveryUsername = "";
        recoveryQuestions = [];

        notify(data.message, "success");
    });
});

$("setup-form").addEventListener("submit", event => {

    runForm(event, async () => {

        const payload = {
            current_password: $("setup-password").value,
            security_answers: collectSecurityAnswers("setup-questions")
        };

        const data = await api(
            "/security-answers",
            "POST",
            payload,
            true
        );

        $("setup-form").reset();

        await loadProfile();

        notify(data.message, "success");
    });
});

$("logout-button").addEventListener("click", logout);

async function initialize() {

    if (getToken()) {

        try {
            await loadProfile();
        } catch (error) {
            sessionStorage.removeItem("access_token");
            showPage("signin");
            notify("Please sign in again.");
        }

    } else {
        showPage("signin");
    }
}

initialize();
