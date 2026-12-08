import UsersDao from "./dao";

export default function UserRoutes(app) {
  const dao = UsersDao();
  const signup = async (req, res) => {
    const user = await dao.findUserByUsername(req.body.username);
    if (user) {
      res.status(400).json({ message: "Username already in use" });
      return;
    }
    const currentUser = await dao.createUser(req.body);
    req.session["currentUser"] = currentUser;
    res.json(currentUser);
  };
  const signin = async (req, res) => {
    const { username, password } = req.body;
    const currentUser = await dao.findUserByCredentials(username, password);
    if (currentUser) {
      req.session["currentUser"] = currentUser;
      res.json(currentUser);
    } else {
      res.status(401).json({ message: "Unable to login. Try again later." });
    }
  };
  const signout = (req, res) => {
    req.session.destroy(() => res.sendStatus(200));
  };
  const profile = (req, res) => {
    const currentUser = req.session["currentUser"];
    if (!currentUser) {
      res.sendStatus(401);
      return;
    }
    res.json(currentUser);
  };
  const updateUser = async (req, res) => {
    const { userId } = req.params;
    const currentUser = await dao.updateUser(userId, req.body);
    if (!currentUser) {
      res.sendStatus(404);
      return;
    }
    // keep the session in sync when users edit their own profile
    if (req.session["currentUser"]?._id === userId) {
      req.session["currentUser"] = currentUser;
    }
    res.json(currentUser);
  };
  app.post("/api/users/signup", signup);
  app.post("/api/users/signin", signin);
  app.post("/api/users/signout", signout);
  app.get("/api/users/profile", profile);
  app.put("/api/users/:userId", updateUser);
}
