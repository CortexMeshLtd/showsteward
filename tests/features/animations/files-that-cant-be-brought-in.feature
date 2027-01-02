Feature: An animation file that can't be brought in

  @screen @32/renamed-text-file-refused
  Scenario: It isn't an animation at all
    Given I have the file "notes.showsteward-anim", with:
      | what   | is          |
      | Really | a text file |
    When I bring in the file "notes.showsteward-anim"
    Then the page says '"notes.showsteward-anim" was not added'
    And the page says "It is not a ShowSteward animation file, or it is damaged."
    And the page has no "Add it"

  @core @animations/files-refused
  Scenario Outline: I am told what is wrong with it
    Given I have the file "party.showsteward-anim", with:
      | what   | is     |
      | Really | <what> |
    When I add the file "party.showsteward-anim"
    Then I am told "<words>"
    And nothing is saved

    Examples:
      | what                                             | words                                                                                                                                           |
      | only half downloaded                             | It is not a ShowSteward animation file, or it is damaged.                                                                                       |
      | an animation with a program in it                | It contains a file type that animations are not allowed to carry (a program).                                                                   |
      | an animation with a script beside it             | It contains a file type that animations are not allowed to carry (a script).                                                                    |
      | an animation with a script on line 2 of its HTML | One of its animations cannot be used. HTML, line 2: Scripts can't be used in this HTML. Use the values on the Values tab, and CSS for movement. |
      | from a newer ShowSteward                         | It was made by a newer version of ShowSteward. Update ShowSteward, then try again.                                                              |
      | larger than 256 MB                               | It is larger than 256 MB, the most an animation file can be.                                                                                    |
      | a game                                           | It is a game. Import it from Game layouts instead.                                                                                              |
      | deleted a moment ago                             | It could not be found or opened.                                                                                                                |
