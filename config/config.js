require('dotenv').config();

module.exports = {
  development: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST_NAME,
    port: Number(process.env.DB_PORT),
    dialect: process.env.DB_TYPE,
    seederStorage: 'sequelize',
    define: {
      underscored: true,
    },
  },
};
