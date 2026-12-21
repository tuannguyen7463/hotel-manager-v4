-- CreateTable
CREATE TABLE `assistant_knowledge` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `systemKey` VARCHAR(30) NULL,
    `title` VARCHAR(120) NOT NULL,
    `keywords` TEXT NOT NULL,
    `answer` TEXT NOT NULL,
    `links` VARCHAR(255) NOT NULL DEFAULT '',
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `assistant_knowledge_systemKey_key`(`systemKey`),
    INDEX `assistant_knowledge_isActive_sortOrder_idx`(`isActive`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
