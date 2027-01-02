Feature: Something I have open is changed somewhere else

  @screen @alerts/alert-changed-elsewhere
  Scenario Outline: The alert I am typing in is changed in another window, and I choose which one to keep
    Given the cheer alert has the sizes "1,000 or more"
    And I have the <thing> open
    When I type "<mine>" in "<box>"
    And "<box>" of the <thing> is changed to "<theirs>" in another window
    Then the page says "This alert was changed somewhere else"
    And I can press "Show the newer one"
    When I press "Commands" on "the menu"
    Then the question says "This alert was changed somewhere else after you opened it."
    When I answer "Keep editing"
    And I press "Show the newer one"
    Then "<box>" is set to "<theirs>"
    When I type "<mine>" in "<box>"
    And "<box>" of the <thing> is changed to "<newest>" in another window
    And I press "Keep mine"
    And I go to another page and come back
    Then "<box>" is set to "<mine>"

    Examples:
      | thing                    | box            | mine  | theirs | newest |
      | cheer alert              | Second line    | Mine  | Theirs | Newest |
      | sizes of the cheer alert | Line 1: amount | 1,500 | 2,000  | 3,000  |

  @screen @alerts/rule-changed-elsewhere
  Scenario: A rule follows the other window by itself until I type, and Save never goes over a newer one
    Given I have the rule "Tea time" open
    When "Send a chat message" of the rule "Tea time" is changed to "Newer still" in another window
    Then "Send a chat message" is set to "Newer still"
    And I am not asked anything
    When I set "Send a chat message" to "Tea, anyone?"
    And "Send a chat message" of the rule "Tea time" is changed to "Theirs" in another window
    Then the page says "This rule was changed somewhere else"
    And I can press "Show the newer one"
    And I can press "Keep mine"
    When I press "Home" on "the menu"
    And I answer "Save"
    Then the question says "This rule was changed somewhere else after you opened it."
    And the rule "Tea time" has:
      | what                | is     |
      | Send a chat message | Theirs |

  @screen @8b/command-changed-both-places
  Scenario: A command that I change in its own editor and in the rule editor
    Given I have the command "!cuppa", with:
      | what                | is        |
      | Send a chat message | Kettle on |
    And I have the command "!cuppa" open
    When I add the check "First time in your chat" to the command "!cuppa" in the rule editor
    Then "When it runs" says "only if it is their first time in your chat"
    When I set "Send a chat message" to "Kettle on!"
    And I press "Home" on "the menu"
    Then I am not asked anything
    And the command "!cuppa" has:
      | what                | is                      |
      | Check               | First time in your chat |
      | Send a chat message | Kettle on!              |

  @screen @alerts/alert-saves-when-back
  Scenario: What I type while ShowSteward's background service has stopped
    Given I have the cheer alert open
    When ShowSteward doesn't answer the page
    And I set "Second line" to "You are a legend"
    And 15 seconds pass
    And ShowSteward answers the page again
    Then the cheer alert has:
      | what        | is               |
      | Second line | You are a legend |
