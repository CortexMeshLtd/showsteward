Feature: Changing my title, category and tags in ShowSteward

  @screen @9f/stream-info-saves @9f/long-title-shown-whole
  Scenario: Stream info opens with what Twitch has, and Enter saves a new title
    Given my stream on Twitch has:
      | what           | is                                               |
      | Title          | Building the nether hub with all of you tonight! |
      | Category       | Minecraft                                        |
      | Language       | English                                          |
      | Tags           | Cosy, Building                                   |
      | Content labels | Mature-rated game, Gambling                      |
    When I press "Stream info"
    Then these say:
      | what           | says                                             |
      | Title          | Building the nether hub with all of you tonight! |
      | Category       | Minecraft                                        |
      | Language       | English                                          |
      | Tags           | Cosy                                             |
      | Tags           | Building                                         |
    And "Gambling" is on
    And "Mature-rated game" says "set by Twitch"
    And "Title" says "48 of 140 characters"
    And "Title" is 3 lines high, with all of it to read
    When I type a title of 140 characters in "Title"
    Then "Title" says "140 of 140 characters"
    And "Title" is 3 to 5 lines high, with all of it to read
    When I type "Nether" in "Title"
    And I press the key "Shift + Enter"
    Then "Title" has the words "Nether"
    When I paste a line break and "tonight" after it
    Then "Title" has the words "Nether tonight"
    When I press the key "Enter"
    Then ShowSteward is asked to "Save the stream info", with:
      | what  | is             |
      | Title | Nether tonight |

  @screen @show/typed-category
  Scenario Outline: A category typed whole is taken, and an empty one takes it away
    Given my category is "Art"
    When I press "Stream info"
    And I type "Mine" in "Category"
    And I press "Save"
    Then I am told "Choose a category from the list"
    When I type "<typed>" in "Category"
    And I press "Save"
    Then ShowSteward is asked to "Save the stream info", with:
      | what     | is         |
      | Category | <category> |

    Examples:
      | typed     | category  |
      | Minecraft | Minecraft |
      | minecraft | Minecraft |
      |           | none      |

  @screen @9f/stream-info-refused
  Scenario: What can't be saved is refused in the window, by the page and by Twitch
    Given I am signed in to Twitch
    When I press "Stream info"
    And I type "" in "Title"
    And I press "Save"
    Then the page says "The title cannot be empty."
    And ShowSteward isn't asked to do anything
    When I type "Nether tonight!" in "Title"
    And I press "Save"
    And Twitch refuses, as "Twitch is not letting you change branded content right now. Try again later."
    Then "Title" has the words "Nether tonight!"
    And "Twitch is not letting you change branded content right now. Try again later." is above "Save"
    When I press the key "Esc"
    And Twitch can't be reached
    And I press "Stream info"
    Then the page says "ShowSteward could not read your stream info"

  @screen @show/old-category-list-never-picked
  Scenario: Enter never picks from a list for what I typed before
    Given these channels are live:
      | channel | category    |
      | Rowan   | Minesweeper |
    When I press "Stream info"
    And I type "mine" in "Category"
    Then "Minecraft" is in the list
    When ShowSteward doesn't answer the page
    And I type "mineswe" in "Category"
    And I press the key "Enter"
    Then "Category" has the words "mineswe"
    When ShowSteward answers the page again
    And I press the key "Enter"
    Then "Category" has the words "Minesweeper"

  @screen @show/tags-refused
  Scenario Outline: A tag Twitch wouldn't take is refused as I add it
    Given my stream on Twitch has:
      | what | is     |
      | Tags | <tags> |
    When I press "Stream info"
    And I press "Add tag"
    And I type "<tag>" in "New tag"
    And I press the key "Enter"
    Then the page says '<why>'

    Examples:
      | tags                                    | tag       | why                                                          |
      | Cosy                                    | very cosy | A tag is letters and digits only, with no spaces or symbols. |
      | Cosy                                    | Cosy      | "Cosy" is already a tag.                                     |
      | One, Two, Three, Four, Five, Six, Seven, Eight, Nine, Ten | Building | Twitch allows up to 10 tags.                |



  @core @show/title-and-label-saved
  Scenario: What I save goes to Twitch
    Given I am signed in to Twitch
    When I save the stream info, with:
      | what           | is              |
      | Title          | Nether tonight! |
      | Content labels | Gambling        |
    Then I am told "Stream info updated"
    And my stream on Twitch has:
      | what           | is              |
      | Title          | Nether tonight! |
      | Content labels | Gambling        |

  @core @show/stream-info-refusals-in-plain-words
  Scenario Outline: A refusal from Twitch comes back in plain words
    Given my title is "Bedtime"
    And Twitch refuses, as "<reason>"
    When I save the stream info, with:
      | what  | is              |
      | Title | Nether tonight! |
    Then I am told "<words>"
    And my title is "Bedtime"

    Examples:
      | reason                                      | words                                                                                                                    |
      | branded content was changed a moment ago    | Twitch is not letting you change branded content right now. Try again later.                                             |
      | there were too many changes in a short time | Twitch says there have been too many changes in a short time, so it did not save the stream info. Try again in a minute. |

  @screen @9f/permission-rows
  Scenario: What Twitch hasn't allowed yet has its own button
    Given Twitch has not let ShowSteward "Stream info"
    And Twitch has not let ShowSteward "Clips"
    And Twitch has not let ShowSteward "Creator goals"
    When I open the Twitch page
    Then these say:
      | what          | says    |
      | Stream info   | Ask now |
      | Clips         | Ask now |
      | Creator goals | Ask now |

  @by-hand @to-build @show/real-stream-info-saved
  Scenario: Asking for one permission, and changing my real channel
    Given I am signed in to Twitch without "Creator goals"
    When I press "Ask now" beside it and allow it on Twitch
    Then "Creator goals" is allowed, and everything I allowed before still is
    When I change the title in Stream info, tick "Gambling" and press "Save"
    Then my channel page on Twitch shows both within a minute
