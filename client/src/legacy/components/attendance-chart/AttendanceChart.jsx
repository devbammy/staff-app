import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const AttendanceBarChart = ({ summary }) => {
  const data = {
    labels: summary?.labels,
    datasets: [
      {
        label: 'Present',
        data: summary?.present,
        backgroundColor: '#07689f',
      },
      {
        label: 'Absent',
        data: summary?.absent,
        backgroundColor: '#c95959ff',
      },
      {
        label: 'Late',
        data: summary?.late,
        backgroundColor: '#7a7a7a',
      },
    ],
  };

  const options = {
    responsive: true,
    scales: {
      y: {
        beginAtZero: true,
        ticks: { precision: 0 },
      },
    },
  };

  return <Bar data={data} options={options} />;
};

export default AttendanceBarChart;
