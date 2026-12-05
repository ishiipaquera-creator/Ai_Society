const Users = window.AISocietyUsers;
const tabs = document.querySelectorAll("[data-tab]");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
function showTab(name){
  document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active",t.dataset.tab===name));
  loginForm.classList.toggle("hidden",name!=="login");
  registerForm.classList.toggle("hidden",name!=="register");
}
tabs.forEach(t=>t.addEventListener("click",()=>showTab(t.dataset.tab)));
document.querySelectorAll(".text-button").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));

registerForm.addEventListener("submit",async e=>{
  e.preventDefault();
  const msg=document.getElementById("registerMessage");
  const name=document.getElementById("registerName").value.trim();
  const username=document.getElementById("registerUsername").value.trim();
  const email=document.getElementById("registerEmail").value.trim().toLowerCase();
  const password=document.getElementById("registerPassword").value;
  if(!Users.USERNAME_RULE.test(username)){msg.textContent="Username must be 3–20 characters: letters, numbers, dots or underscores.";return;}
  if(Users.findByEmail(email)){msg.textContent="An account with this email already exists.";return;}
  if(Users.usernameTaken(username,email)){msg.textContent="That username is taken. Try another one.";return;}
  const user={name,username,email,phone:"",address:""};
  await Users.setPassword(user,password);
  const list=Users.users(); list.push(user); Users.saveUsers(list);
  Users.startSession(user,{isNew:true});
  location.href="home.html";
});

loginForm.addEventListener("submit",async e=>{
  e.preventDefault();
  const msg=document.getElementById("loginMessage");
  const password=document.getElementById("loginPassword").value;
  const id=document.getElementById("loginEmail").value;
  const user=Users.findByLogin(id);
  const wrong="Email, username or password is incorrect. Create an account first if you are new.";
  if(!user){ // not a customer: maybe the store administrator (checked on the server)
    try{
      const r=await fetch("/api/admin/login",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:id.trim(),password})});
      if(r.ok){location.href="admin-orders.html";return;}
      if(r.status===429){msg.textContent="Too many attempts. Please wait 15 minutes and try again.";return;}
    }catch(err){}
    msg.textContent=wrong;return;
  }
  if(!(await Users.checkPassword(user,password))){msg.textContent=wrong;return;}
  if(!user.pw){ // upgrade an older plain-text password to a salted hash
    const list=Users.users(), rec=list.find(u=>u.email===user.email);
    if(rec){await Users.setPassword(rec,password);Users.saveUsers(list);}
  }
  Users.startSession(user);
  location.href="home.html";
});
