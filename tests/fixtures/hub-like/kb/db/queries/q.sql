-- Monthly sales
SELECT YEAR(OrderDate) AS Y, MONTH(OrderDate) AS M, SUM(Amount) AS Sales
FROM dbo.T
GROUP BY YEAR(OrderDate), MONTH(OrderDate);
