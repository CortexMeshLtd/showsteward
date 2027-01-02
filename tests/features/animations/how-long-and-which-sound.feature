Feature: How long an animation is, and its sound

  @screen @17/times-and-sound
  Scenario: Change how long it is, its sound and its effects
    Given I have the animation "My text pop", with:
      | what    | is                  |
      | Length  | 4 s                 |
      | Leaves  | 0.5 s               |
      | Sound   | Party pop, 0.5 s in |
      | Effects | Confetti, on line 8 |
    And I have the animation "My text pop" open
    When I choose "Settings"
    And I type "6" in "Length"
    Then "Leaves" is set to "0.5 s"
    When I set "Sound" to "Whoosh"
    And I press "Save"
    Then the animation "My text pop" has:
      | what   | is                                  |
      | Length | 6 s                                 |
      | Leaves | 0.5 s                               |
      | Sound  | Whoosh, 0.5 s in, as loud as before |
    When I press "Change…" on "Effects"
    Then the keyboard is on "HTML, line 8"
    When I press "Sound"
    And I choose the file "Fanfare"
    And I choose "Settings"
    Then the page says "It has 2 sounds, which are in the HTML"

  @screen @animations/ways-to-type-a-time
  Scenario Outline: I can type a time as I like
    Given I have the animation "My text pop", with:
      | what   | is  |
      | Length | 4 s |
    And I have the animation "My text pop" open
    When I choose "Settings"
    And I type "<typed>" in "Length"
    And I press "Save"
    Then the animation "My text pop" has:
      | what   | is       |
      | Length | <length> |

    Examples:
      | typed  | length |
      | 6      | 6 s    |
      | 6 s    | 6 s    |
      | 6500ms | 6.5 s  |
      | 6,5    | 6.5 s  |
      | 60     | 60 s   |

  @screen @animations/a-length-that-cant-be
  Scenario Outline: A length that can't be
    Given I have the animation "My text pop", with:
      | what     | is    |
      | Length   | 4 s   |
      | Comes in | 0.7 s |
      | Leaves   | 0.5 s |
    And I have the animation "My text pop" open
    When I choose "Settings"
    And I type "<typed>" in "Length"
    Then the page says "<words>"
    And the page says "Everything is saved"

    Examples:
      | typed | words                                                                  |
      | 90    | From 0.1 to 60 seconds.                                                |
      | 60.1  | From 0.1 to 60 seconds.                                                |
      | 0     | From 0.1 to 60 seconds.                                                |
      | soon  | Seconds, such as 0.6.                                                  |
      | 1     | It takes 1.2 s to come in and leave, so it can't be shorter than that. |

  @screen @animations/stays-needs-a-way-out
  Scenario: One that stays needs a way to leave
    Given I have the animation "My text pop", with:
      | what   | is      |
      | Leaves | not set |
    And I have the animation "My text pop" open
    When I choose "Settings"
    Then I can't press "Stays until you hide it", as "It needs a way out for this"
