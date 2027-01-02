Feature: A rule starts a program on my computer

  @core @69/run-a-program
  Scenario: I choose a program and test it
    Given I have the rule "Lamp", with:
      | step          | does              |
      | Run a program | No program chosen |
    When I choose the file "lights.bat"
    Then I am told "ShowSteward can't run .bat or .cmd files: Windows starts them through a command prompt, which ShowSteward never uses. Choose the program itself."
    And the step "Run a program" says "No program chosen"
    When I choose the file "lights.CMD"
    Then I am told "ShowSteward can't run .bat or .cmd files: Windows starts them through a command prompt, which ShowSteward never uses. Choose the program itself."
    And the step "Run a program" says "No program chosen"
    When I choose the file "lights.exe"
    And I set "Arguments" to "--times 5"
    And I test the step "Run a program" of "Lamp"
    Then the program "lights.exe" is started with "--times 5"
    When the program "lights.exe" ends after 2 seconds
    Then the step "Run a program" says:
      | words                |
      | Finished in 2.0 s    |
      | lights.exe --times 5 |
    When I test the rule "Lamp"
    Then the program "lights.exe" is started with "--times 5"

  @core @lights/viewers-words-refused
  Scenario Outline: Nothing a viewer typed can reach a program: <typed>
    Given I have the rule "Lamp", with:
      | step          | does       |
      | Run a program | lights.exe |
    When I set "Arguments" to "<typed>"
    Then I am told "Only numbers from the event. Nothing a viewer typed can be passed to a program."
    And the rule "Lamp" is as I left it

    Examples:
      | typed     |
      | {user}    |
      | {message} |
      | {input}   |
      | {1}       |
      | { user }  |

  @core @lights/program-gets-raid-size
  Scenario: A program gets a raid's size, and doesn't hold the rule up
    Given I have the rule "Raid", with:
      | step                | does                                                     |
      | When                | Somebody raids me                                        |
      | Run a program       | lights.exe --viewers {viewers}, waiting up to 30 seconds |
      | Send a chat message | Ready                                                    |
    When OtherStreamer raids me with 42 viewers
    Then the program "lights.exe" is started with "--viewers 42"
    When 30 seconds pass
    Then ShowSteward says "Ready" in chat
    And the program "lights.exe" is still open

  @core @lights/program-folder-and-no-waiting
  Scenario: A program starts in the folder I chose, and the rule can carry on at once
    Given I have the rule "Lamp", with:
      | step                | does                                                   |
      | Run a program       | lights.exe, starting in D:\Lights, carrying on at once |
      | Send a chat message | Ready                                                  |
    When the rule "Lamp" runs
    Then the program "lights.exe" is started in "D:\Lights"
    And ShowSteward says "Ready" in chat
    And the program "lights.exe" is still open

  @core @lights/program-fails
  Scenario: I am told why a program failed
    Given I have the rule "Lamp", with:
      | step          | does       |
      | Run a program | lights.exe |
    When I test the step "Run a program" of "Lamp"
    And the program "lights.exe" ends with error code 3
    Then I am told "It ended with error code 3"
    When the file "lights.exe" can't be found
    And I test the step "Run a program" of "Lamp"
    Then I am told "ShowSteward couldn't find the program"

  @core @69/arguments-changed-elsewhere
  Scenario: A program runs only with the arguments it was chosen with, until I choose it again
    Given I have the rule "Lamp", with:
      | step          | does                       |
      | Run a program | lights.exe, with --times 5 |
    When my assistant changes the arguments of "Lamp" to "--times 500"
    And I test the rule "Lamp"
    Then the program "lights.exe" isn't started
    And I am told "Choose the program again to run it with these arguments and this folder: ShowSteward runs a program only with the ones it was chosen with on this PC."
    And the rule "Lamp" needs a look
    When I choose the file "lights.exe"
    And I test the step "Run a program" of "Lamp"
    Then the rule "Lamp" doesn't need a look
    And the program "lights.exe" is started with "--times 500"

  @core @lights/program-changed-elsewhere
  Scenario: A program my assistant chose never runs, until I choose it myself
    Given I have the rule "Lamp", with:
      | step          | does       |
      | Run a program | lights.exe |
    When my assistant changes the program of "Lamp" to "calc.exe"
    And I test the rule "Lamp"
    Then the program "calc.exe" isn't started
    And I am told "Choose the program again: ShowSteward runs only a program you chose on this PC."
    And the rule "Lamp" needs a look
    When I test the step "Run a program" of "Lamp"
    Then the program "calc.exe" isn't started
    When I choose the file "calc.exe"
    And the rule "Lamp" runs
    Then the program "calc.exe" is started with ""

  @core @lights/imported-program-dropped
  Scenario: A rule file can't choose a program on my computer
    Given I have the file "friend.showsteward", with:
      | step          | does       |
      | Run a program | lights.exe |
    When I choose the file "friend.showsteward"
    Then the Automation page says "Step 1 needs a look"
    And the step "Run a program" says "No program chosen"

  @screen @lights/insert-only-numbers
  Scenario: The step shows the end of a long path, and offers only numbers
    Given I have the rule "Raid", with:
      | step          | does                                                                       |
      | When          | Somebody raids me                                                          |
      | Run a program | C:\Users\me\Documents\Stream things\Tools\Lights\Newest version\lights.exe |
    When I open the rule "Raid"
    And I open "Step 1"
    Then the end of "Program" is in view: "lights.exe"
    When I open "Insert a number"
    Then "{viewers}" is in the list
    And "{user}" isn't in the list
