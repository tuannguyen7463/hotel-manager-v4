const { PrismaClient } = require('@prisma/client');
import { NextFunction, Request, Response } from "express";

const getTeamPage = async (req : Request , res : Response) => {
    res.render("client/team/show.ejs")
}

// Trang giới thiệu trưởng nhóm (sửa nội dung trong views/client/team/leader.ejs)
const getLeaderPage = (req: Request, res: Response) => res.render("client/team/leader.ejs");

export {
    getTeamPage,
    getLeaderPage
}