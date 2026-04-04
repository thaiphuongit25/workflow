class TasksController < ApplicationController
  before_action :set_task, only: %i[edit update destroy]

  def index
    @tasks = current_user.tasks.by_deadline
    @task  = Task.new
  end

  def create
    @task = current_user.tasks.build(task_params)

    if @task.save
      respond_to do |format|
        format.html { redirect_to tasks_path, notice: "Đã tạo task thành công" }
        format.turbo_stream do
          render turbo_stream: [
            turbo_stream.prepend("task_list", partial: "tasks/task", locals: { task: @task }),
            turbo_stream.replace("task_form", partial: "tasks/form", locals: { task: Task.new })
          ]
        end
      end
    else
      respond_to do |format|
        format.html { render :index, status: :unprocessable_entity }
        format.turbo_stream do
          render turbo_stream: turbo_stream.replace(
            "task_form",
            partial: "tasks/form",
            locals:  { task: @task }
          )
        end
      end
    end
  end

  def update
    if @task.update(task_params)
      respond_to do |format|
        format.html { redirect_to tasks_path, notice: "Đã cập nhật task" }
        format.turbo_stream do
          render turbo_stream: turbo_stream.replace(
            "task_#{@task.id}",
            partial: "tasks/task",
            locals:  { task: @task }
          )
        end
      end
    else
      respond_to do |format|
        format.html { render :edit, status: :unprocessable_entity }
        format.turbo_stream do
          render turbo_stream: turbo_stream.replace(
            "task_form_#{@task.id}",
            partial: "tasks/form",
            locals:  { task: @task }
          )
        end
      end
    end
  end

  def destroy
    @task.destroy!
    respond_to do |format|
      format.html { redirect_to tasks_path, notice: "Đã xóa task" }
      format.turbo_stream do
        render turbo_stream: turbo_stream.remove("task_#{@task.id}")
      end
    end
  end

  private

  def set_task
    @task = current_user.tasks.find(params[:id])
  end

  def task_params
    params.require(:task).permit(:title, :description, :deadline, :status)
  end
end
