from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from database import engine, Base, get_db
from models import User, SecurityQuestion, UserSecurityAnswer
from schemas import UserCreate, UserLogin, SecurityAnswersSetup, ForgotPasswordRequest, ResetPasswordRequest
from security import hash_password, verify_password, create_access_token
from dependencies import get_current_user

Base.metadata.create_all(bind=engine)

app = FastAPI(title="SecureAuth API")

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health_check():
    return {"status": "Application is running"}


@app.post("/signup", status_code=201)
def signup(user: UserCreate, db: Session = Depends(get_db)):

    existing_username = db.query(User).filter(
        User.username == user.username
    ).first()

    if existing_username:
        raise HTTPException(
            status_code=409,
            detail="Username already exists"
        )

    existing_email = db.query(User).filter(
        User.email == user.email
    ).first()

    if existing_email:
        raise HTTPException(
            status_code=409,
            detail="Email already exists"
        )

    question_ids = [
        item.question_id for item in user.security_answers
    ]

    existing_questions = db.query(SecurityQuestion).filter(
        SecurityQuestion.id.in_(question_ids)
    ).all()

    if len(existing_questions) != len(question_ids):
        raise HTTPException(
            status_code=400,
            detail="One or more security questions are invalid"
        )

    new_user = User(
        username=user.username,
        email=user.email,
        password_hash=hash_password(user.password)
    )

    try:
        db.add(new_user)
        db.flush()

        for item in user.security_answers:

            security_answer = UserSecurityAnswer(
                user_id=new_user.id,
                question_id=item.question_id,
                answer_hash=hash_password(item.answer)
            )

            db.add(security_answer)

        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Registration failed due to a data conflict"
        )

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Account creation failed"
        )

    db.refresh(new_user)

    return {
        "message": "Account created successfully",
        "user_id": new_user.id,
        "username": new_user.username
    }


@app.post("/signin")
def signin(user: UserLogin, db: Session = Depends(get_db)):

    existing_user = db.query(User).filter(
        User.username == user.username
    ).first()

    if not existing_user:
        raise HTTPException(
            status_code=401,
            detail="Invalid username"
        )

    if not existing_user.password_hash or not verify_password(
        user.password,
        existing_user.password_hash
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid password"
        )

    if not existing_user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Account is inactive"
        )

    access_token = create_access_token(existing_user.id)

    return {
        "message": "Sign in successful",
        "user_id": existing_user.id,
        "username": existing_user.username,
        "access_token": access_token,
        "token_type": "bearer"
    }


@app.get("/profile")
def get_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):

    answer_count = db.query(UserSecurityAnswer).filter(
        UserSecurityAnswer.user_id == current_user.id
    ).count()

    return {
        "user_id": current_user.id,
        "username": current_user.username,
        "email": current_user.email,
        "created_at": current_user.created_at,
        "security_questions_configured": answer_count == 3
    }


@app.get("/security-questions")
def get_security_questions(db: Session = Depends(get_db)):

    questions = db.query(SecurityQuestion).order_by(
        SecurityQuestion.id
    ).all()

    return questions


@app.post("/security-answers", status_code=201)
def setup_security_answers(
    data: SecurityAnswersSetup,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):

    locked_user = db.query(User).filter(
        User.id == current_user.id
    ).populate_existing().with_for_update().first()

    if not locked_user or not locked_user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Account is unavailable"
        )

    if not locked_user.password_hash or not verify_password(
        data.current_password,
        locked_user.password_hash
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid password"
        )

    existing_answers = db.query(UserSecurityAnswer).filter(
        UserSecurityAnswer.user_id == locked_user.id
    ).first()

    if existing_answers:
        raise HTTPException(
            status_code=409,
            detail="Security questions are already configured"
        )

    question_ids = [
        item.question_id for item in data.security_answers
    ]

    existing_questions = db.query(SecurityQuestion).filter(
        SecurityQuestion.id.in_(question_ids)
    ).all()

    if len(existing_questions) != len(question_ids):
        raise HTTPException(
            status_code=400,
            detail="One or more security questions are invalid"
        )

    try:
        for item in data.security_answers:

            security_answer = UserSecurityAnswer(
                user_id=locked_user.id,
                question_id=item.question_id,
                answer_hash=hash_password(item.answer)
            )

            db.add(security_answer)

        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Security answer setup failed due to a data conflict"
        )

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Security answer setup failed"
        )

    return {
        "message": "Security questions configured successfully",
        "user_id": locked_user.id
    }


@app.post("/forgot-password")
def forgot_password(
    data: ForgotPasswordRequest,
    db: Session = Depends(get_db)
):

    existing_user = db.query(User).filter(
        User.username == data.username
    ).first()

    if not existing_user or not existing_user.is_active:
        raise HTTPException(
            status_code=404,
            detail="Password recovery is unavailable"
        )

    questions = db.query(
        SecurityQuestion.id,
        SecurityQuestion.question
    ).join(
        UserSecurityAnswer,
        SecurityQuestion.id == UserSecurityAnswer.question_id
    ).filter(
        UserSecurityAnswer.user_id == existing_user.id
    ).order_by(SecurityQuestion.id).all()

    if len(questions) != 3:
        raise HTTPException(
            status_code=400,
            detail="Security questions are not configured"
        )

    return {
        "security_questions": [
            {
                "question_id": item.id,
                "question": item.question
            }
            for item in questions
        ]
    }


@app.post("/reset-password")
def reset_password(
    data: ResetPasswordRequest,
    db: Session = Depends(get_db)
):

    existing_user = db.query(User).filter(
        User.username == data.username
    ).with_for_update().first()

    if not existing_user or not existing_user.is_active:
        raise HTTPException(
            status_code=401,
            detail="Security verification failed"
        )

    stored_answers = db.query(UserSecurityAnswer).filter(
        UserSecurityAnswer.user_id == existing_user.id
    ).all()

    if len(stored_answers) != 3:
        raise HTTPException(
            status_code=400,
            detail="Security questions are not configured"
        )

    stored_answer_map = {
        item.question_id: item.answer_hash
        for item in stored_answers
    }

    submitted_question_ids = {
        item.question_id for item in data.security_answers
    }

    if submitted_question_ids != set(stored_answer_map.keys()):
        raise HTTPException(
            status_code=400,
            detail="Invalid security questions"
        )

    verification_results = []

    for item in data.security_answers:

        is_valid = verify_password(
            item.answer,
            stored_answer_map[item.question_id]
        )

        verification_results.append(is_valid)

    if not all(verification_results):
        raise HTTPException(
            status_code=401,
            detail="One or more security answers are incorrect"
        )

    try:
        existing_user.password_hash = hash_password(
            data.new_password
        )

        db.commit()

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Password reset failed"
        )

    return {
        "message": "Password reset successfully"
    }